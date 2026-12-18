/**
 * Runs the packaged image model with TensorFlow.js in the service worker.
 *
 * - The model (models/nsfw-mobilenet-v2) is read from the extension's own files; nothing is
 *   downloaded and no picture leaves the browser.
 * - WebGL (the graphics processor, through OffscreenCanvas) is tried first, then the plain
 *   JavaScript CPU backend. A backend counts only after a first run on it succeeds.
 * - One picture at a time. A run that fails drops the model so the next call loads it again;
 *   a load that fails is not retried for a minute, and every call in that minute fails, which
 *   keeps the videos that needed the check hidden.
 */
import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';
import '@tensorflow/tfjs-backend-webgl';
import { loadLayersModel, type LayersModel } from '@tensorflow/tfjs-layers';
import type { ImageModel, PixelGrid } from '../classifier/classifier.interface';
import { scoresFromOutput, toModelInput } from '../classifier/image-model';
import { IMAGE_MODEL } from '../shared/constants';
import type { ImageModelBackend, ImageModelStatus } from '../shared/messages';
import type { ImageModelScores } from '../shared/types';
import { Semaphore, errorMessage } from '../shared/utils/async';

const BACKENDS: readonly ImageModelBackend[] = ['webgl', 'cpu'];
const RETRY_AFTER_MS = 60_000;
/** Timing is averaged over this many recent runs. */
const TIMING_WINDOW = 20;

const SIZE = IMAGE_MODEL.inputSize;
const INPUT_SHAPE: [number, number, number, number] = [1, SIZE, SIZE, 3];

interface Loaded {
  model: LayersModel;
  backend: ImageModelBackend;
}

/** The model must take one 224×224 RGB picture and return the five class probabilities. */
function checkShape(model: LayersModel): void {
  const input = model.inputs[0]?.shape;
  const output = model.outputs[0]?.shape;
  const same = (a: readonly (number | null)[] | undefined, b: readonly (number | null)[]): boolean =>
    a?.length === b.length && a.every((x, i) => x === b[i]);
  if (model.inputs.length !== 1 || !same(input, [null, SIZE, SIZE, 3]) || !same(output, [null, IMAGE_MODEL.classes.length])) {
    throw new Error('The packaged image model has an unexpected shape');
  }
}

async function predict(model: LayersModel, input: Float32Array): Promise<Float32Array> {
  const output = tf.tidy(() => {
    const result = model.predict(tf.tensor4d(input, INPUT_SHAPE));
    if (Array.isArray(result)) throw new Error('The image model returned several outputs');
    return result;
  });
  try {
    const values = await output.data();
    if (!(values instanceof Float32Array)) throw new Error('The image model returned no numbers');
    return values;
  } finally {
    output.dispose();
  }
}

export class TfImageModel implements ImageModel {
  private loading: Promise<Loaded> | null = null;
  private loaded: Loaded | null = null;
  private failure: { message: string; at: number } | null = null;
  private readonly gate = new Semaphore(1);
  private readonly timings: number[] = [];
  private runs = 0;

  constructor(
    private readonly modelUrl: string,
    private readonly now: () => number = Date.now,
  ) {}

  status(): ImageModelStatus {
    const timings = this.timings;
    return {
      state: this.loaded ? 'ready' : this.loading ? 'loading' : this.failure ? 'failed' : 'not-loaded',
      backend: this.loaded?.backend ?? null,
      averageMs: timings.length > 0 ? Math.round(timings.reduce((a, b) => a + b, 0) / timings.length) : null,
      runs: this.runs,
      error: this.loaded ? null : (this.failure?.message ?? null),
    };
  }

  /** Loads the model if needed and times one run on a blank picture. */
  async test(): Promise<ImageModelStatus> {
    // A dashboard test is an explicit request: try again now rather than after the pause.
    this.failure = null;
    try {
      await this.gate.run(async () => {
        const { model } = await this.load();
        await this.timed(() => predict(model, new Float32Array(SIZE * SIZE * 3)));
      });
    } catch {
      // The failure is part of the status.
    }
    return this.status();
  }

  classify(pixels: PixelGrid, signal: AbortSignal): Promise<ImageModelScores> {
    return this.gate.run(async () => {
      signal.throwIfAborted();
      const input = toModelInput(pixels);
      const { model } = await this.load();
      signal.throwIfAborted();
      try {
        return scoresFromOutput(await this.timed(() => predict(model, input)));
      } catch (error) {
        this.unload(); // a lost graphics context, for example: start over on the next call
        throw error;
      }
    });
  }

  private async timed<T>(run: () => Promise<T>): Promise<T> {
    const started = performance.now();
    const result = await run();
    this.timings.push(performance.now() - started);
    if (this.timings.length > TIMING_WINDOW) this.timings.shift();
    this.runs++;
    return result;
  }

  private load(): Promise<Loaded> {
    if (this.loaded) return Promise.resolve(this.loaded);
    const failure = this.failure;
    if (failure && this.now() - failure.at < RETRY_AFTER_MS) {
      return Promise.reject(new Error(`The image model could not start: ${failure.message}`));
    }
    this.loading ??= this.loadNow().then(
      (loaded) => {
        this.loaded = loaded;
        this.loading = null;
        this.failure = null;
        return loaded;
      },
      (error: unknown) => {
        this.loading = null;
        this.failure = { message: errorMessage(error), at: this.now() };
        throw error;
      },
    );
    return this.loading;
  }

  private async loadNow(): Promise<Loaded> {
    tf.enableProdMode();
    const errors: string[] = [];
    for (const backend of BACKENDS) {
      let model: LayersModel | null = null;
      try {
        if (!(await tf.setBackend(backend))) throw new Error('not supported here');
        await tf.ready();
        model = await loadLayersModel(tf.io.http(this.modelUrl));
        checkShape(model);
        // The first run compiles the WebGL programs; it also proves the backend really works.
        scoresFromOutput(await predict(model, new Float32Array(SIZE * SIZE * 3)));
        return { model, backend };
      } catch (error) {
        model?.dispose();
        errors.push(`${backend}: ${errorMessage(error)}`);
      }
    }
    throw new Error(errors.join('; '));
  }

  private unload(): void {
    this.loaded?.model.dispose();
    this.loaded = null;
  }
}
