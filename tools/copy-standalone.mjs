import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { build } from 'esbuild';
import { parseSealedArchive, sealedContentUrl } from '../apps/web/src/app/protected-archive.ts';

const webRoot = resolve('dist/web/browser');
await mkdir(resolve(webRoot, 'embed'), { recursive: true });
await mkdir(resolve(webRoot, 'examples/vanilla'), { recursive: true });
await copyFile(resolve('dist/web-component/investigation-board.js'), resolve(webRoot, 'embed/investigation-board.js'));
await copyFile(resolve('dist/web-component/investigation-board.js.map'), resolve(webRoot, 'embed/investigation-board.js.map'));
await copyFile(resolve('examples/vanilla-html/index.html'), resolve(webRoot, 'examples/vanilla/index.html'));
await build({
  entryPoints: ['examples/vanilla-html/unlock.ts'], bundle: true, minify: true, format: 'esm', target: 'es2022',
  outfile: resolve(webRoot, 'examples/vanilla/unlock.js'),
});

const archive = parseSealedArchive(JSON.parse(await readFile(resolve(webRoot, sealedContentUrl), 'utf8')));
for (const page of archive.pages) {
  const destination = resolve(webRoot, page);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(resolve(webRoot, 'index.html'), destination);
}
console.log('✓ Web Component et exemple autonome copiés dans le build Pages');
