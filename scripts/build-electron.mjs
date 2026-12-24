import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('dist-electron');
fs.mkdirSync(outDir, { recursive: true });

await Promise.all([
  esbuild.build({
    entryPoints: ['electron/main.ts'],
    outfile: 'dist-electron/main.mjs',
    format: 'esm',
    platform: 'node',
    target: 'node22',
    bundle: true,
    sourcemap: false,
    external: ['electron', 'music-metadata', '@particle/dbus-next'],
    logLevel: 'info',
  }),
  esbuild.build({
    entryPoints: ['electron/preload.ts'],
    outfile: 'dist-electron/preload.cjs',
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    bundle: true,
    sourcemap: false,
    external: ['electron'],
    logLevel: 'info',
  }),
]);

console.log('Built dist-electron/main.mjs and dist-electron/preload.cjs');
