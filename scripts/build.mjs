/**
 * Builds the unpacked extension into dist/.
 *
 *   node scripts/build.mjs           production build (minified)
 *   node scripts/build.mjs --watch   development build, rebuilt on change
 *
 * Output: manifest.json, background.js, content.{js,css} (YouTube), content-facebook.{js,css},
 * content-instagram.{js,css}, content-tiktok.{js,css}, content-web.{js,css} and
 * content-embed.{js,css} (registered at run time for those sites and the user's websites),
 * popup.{html,js,css}, dashboard.{html,js,css}, icons/ and models/ (the
 * on-device image model). Every script is bundled; nothing is loaded remotely.
 */
import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeIcons } from './generate-icons.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');
const production = !watch;

/** Stylesheets generated from TypeScript: output file → [source module, exported builder]. */
const STYLESHEETS = {
  'content.css': ['src/content/css.ts', 'buildContentCss'],
  'content-facebook.css': ['src/content/facebook/css.ts', 'buildFacebookCss'],
  'content-instagram.css': ['src/content/instagram/css.ts', 'buildInstagramCss'],
  'content-tiktok.css': ['src/content/tiktok/css.ts', 'buildTikTokCss'],
  'content-web.css': ['src/content/web/css.ts', 'buildWebCss'],
  'content-embed.css': ['src/content/embed/css.ts', 'buildEmbedCss'],
};

async function buildCss(source, builder) {
  // The css modules are plain TypeScript with no browser dependencies: bundle in memory and run.
  const result = await esbuild.build({
    entryPoints: [path.join(root, source)],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  return mod[builder]();
}

/**
 * The on-device image model (see scripts/extract-image-model.mjs), copied into dist/ only if
 * every file still has the hash recorded when it was extracted.
 */
const IMAGE_MODEL_DIR = 'models/nsfw-mobilenet-v2';
const IMAGE_MODEL_FILES = {
  'model.json': '29257b4c8074eb7423f138a06ba60719db0730bd56045cbd49ec7dc3ec07af35',
  'weights.bin': '8e7dddbb16acacc1bf1601b1b8a761e730ff934b7f2d7771312b2f000e5f5f13',
  LICENSE: '2f7fe40b4f0d97020f0a0dc2214d637471f6204e565eb83e9fd414f0e5287d94',
};

async function copyImageModel() {
  await mkdir(path.join(dist, IMAGE_MODEL_DIR), { recursive: true });
  for (const [file, expected] of Object.entries(IMAGE_MODEL_FILES)) {
    const data = await readFile(path.join(root, IMAGE_MODEL_DIR, file));
    const actual = createHash('sha256').update(data).digest('hex');
    if (actual !== expected) throw new Error(`${IMAGE_MODEL_DIR}/${file} does not match its recorded hash`);
    await writeFile(path.join(dist, IMAGE_MODEL_DIR, file), data);
  }
}

async function writeStatic() {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const manifest = JSON.parse(await readFile(path.join(root, 'src/manifest.json'), 'utf8'));
  manifest.version = pkg.version;
  await Promise.all([
    writeFile(path.join(dist, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`),
    ...Object.entries(STYLESHEETS).map(async ([file, [source, builder]]) =>
      writeFile(path.join(dist, file), await buildCss(source, builder)),
    ),
    copyFile(path.join(root, 'src/popup/popup.html'), path.join(dist, 'popup.html')),
    copyFile(path.join(root, 'src/dashboard/dashboard.html'), path.join(dist, 'dashboard.html')),
    writeIcons(path.join(dist, 'icons')),
    copyImageModel(),
  ]);
}

/** Fails the build if a bundle contains dynamic code evaluation or a remote script URL. */
async function checkBundles() {
  const forbidden = [/\beval\(/, /\bnew Function\(/, /<script[^>]+src=["']https?:/i, /importScripts\(/];
  const problems = [];
  for (const file of await readdir(dist)) {
    if (!/\.(js|html)$/.test(file)) continue;
    const text = await readFile(path.join(dist, file), 'utf8');
    for (const pattern of forbidden) if (pattern.test(text)) problems.push(`${file}: matches ${pattern}`);
  }
  if (problems.length > 0) throw new Error(`Unsafe code found in the build:\n${problems.join('\n')}`);
}

const staticFiles = {
  name: 'static-files',
  setup(build) {
    build.onEnd(async (result) => {
      if (result.errors.length > 0) return;
      try {
        await writeStatic();
        await checkBundles();
        if (watch) console.log(`[${new Date().toLocaleTimeString()}] rebuilt`);
      } catch (error) {
        console.error(error);
        if (!watch) process.exitCode = 1;
      }
    });
  },
};

const options = {
  entryPoints: {
    background: path.join(root, 'src/background/service-worker.ts'),
    content: path.join(root, 'src/content/index.ts'),
    'content-facebook': path.join(root, 'src/content/facebook/index.ts'),
    'content-instagram': path.join(root, 'src/content/instagram/index.ts'),
    'content-tiktok': path.join(root, 'src/content/tiktok/index.ts'),
    'content-web': path.join(root, 'src/content/web/index.ts'),
    'content-embed': path.join(root, 'src/content/embed/index.ts'),
    popup: path.join(root, 'src/popup/main.tsx'),
    dashboard: path.join(root, 'src/dashboard/main.tsx'),
  },
  outdir: dist,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome120'],
  jsx: 'automatic',
  minify: production,
  sourcemap: production ? false : 'inline',
  legalComments: production ? 'none' : 'inline',
  charset: 'utf8',
  define: { 'process.env.NODE_ENV': JSON.stringify(production ? 'production' : 'development') },
  logLevel: 'info',
  plugins: [staticFiles],
};

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('Watching for changes. Load dist/ as an unpacked extension.');
} else {
  const result = await esbuild.build(options);
  if (result.errors.length > 0 || process.exitCode) process.exit(1);
  console.log('Build complete: dist/');
}
