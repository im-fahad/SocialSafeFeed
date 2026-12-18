/**
 * Extracts the on-device image model from the nsfwjs npm package into models/.
 *
 *   npm pack nsfwjs@4.4.0 && tar xzf nsfwjs-4.4.0.tgz
 *   node scripts/extract-image-model.mjs ./package
 *
 * nsfwjs ships its MobileNetV2 model as two UMD modules (the model topology and the weights as
 * base64). This writes them out as a plain TensorFlow.js layers model (model.json plus one
 * weights.bin) so the extension can load it from its own package, without the nsfwjs runtime.
 * Run it only to update the model; the output is committed, and the build checks its hashes.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'models/nsfw-mobilenet-v2');
const pkgDir = path.resolve(process.argv[2] ?? '');
const require = createRequire(path.join(pkgDir, 'package.json'));

const pkg = require('./package.json');
if (pkg.name !== 'nsfwjs') throw new Error(`Expected the nsfwjs package, found ${pkg.name}`);
const modelDir = './dist/models/mobilenet_v2';
const topology = require(`${modelDir}/model.min.js`);
const shard = require(`${modelDir}/group1-shard1of1.min.js`);
const base64 = typeof shard === 'string' ? shard : shard.default;
if (typeof base64 !== 'string') throw new Error('Unexpected weights module');
const manifest = topology.weightsManifest;
if (!Array.isArray(manifest) || manifest.length !== 1) throw new Error('Expected one weights group');

const model = {
  format: 'layers-model',
  generatedBy: `nsfwjs ${pkg.version} (MobileNetV2, 224x224)`,
  convertedBy: 'scripts/extract-image-model.mjs',
  modelTopology: topology.modelTopology,
  weightsManifest: [{ paths: ['weights.bin'], weights: manifest[0].weights }],
};
const json = JSON.stringify(model);
const weights = Buffer.from(base64, 'base64');

await mkdir(out, { recursive: true });
await writeFile(path.join(out, 'model.json'), json);
await writeFile(path.join(out, 'weights.bin'), weights);
await copyFile(path.join(pkgDir, 'LICENSE'), path.join(out, 'LICENSE'));

const sha = (data) => createHash('sha256').update(data).digest('hex');
console.log(`nsfwjs ${pkg.version}`);
console.log(`model.json   ${Buffer.byteLength(json)} bytes  sha256 ${sha(json)}`);
console.log(`weights.bin  ${weights.length} bytes  sha256 ${sha(weights)}`);
console.log('Update IMAGE_MODEL_FILES in scripts/build.mjs with these hashes.');
