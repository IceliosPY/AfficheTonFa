import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateGraph } from '../packages/shared-types/src/validation.ts';
import {
  graphDirectory, IncorrectAccessCode, isProtectedPath, openArchive, parseSealedArchive, protectedDirectories, sealArchive, sealedContentUrl,
} from '../apps/web/src/app/protected-archive.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const draft = join(root, 'private-content');
const archivePath = join(root, 'apps/web/public', sealedContentUrl);

export function validateArchivedGraphs(files) {
  if (!Object.hasOwn(files, `${graphDirectory}/demonstration.json`)) throw new Error('Le graphe principal est requis.');
  for (const [path, content] of Object.entries(files)) {
    if (!path.startsWith(`${graphDirectory}/`) || !path.endsWith('.json') || path.endsWith('/index.json')) continue;
    const graph = JSON.parse(Buffer.from(content, 'base64').toString('utf8'));
    const result = validateGraph(graph);
    if (!result.success) throw new Error(`${path}\n${result.issues.map(issue => `  ${issue.path}: ${issue.message}`).join('\n')}`);
    console.log(`✓ ${path} (${graph.nodes.length} nœuds, ${graph.edges.length} relations)`);
  }
}

export async function readDraft() {
  const files = {};
  for (const directory of protectedDirectories) {
    const entries = await readdir(join(draft, directory), { recursive: true, withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const location = join(entry.parentPath, entry.name);
      const path = relative(draft, location).split('\\').join('/');
      if (!isProtectedPath(path)) throw new Error(`Chemin de fichier invalide: ${path}`);
      files[path] = (await readFile(location)).toString('base64');
    }
  }
  return files;
}

async function main() {
  const [action, passwordFile] = process.argv.slice(2);
  if (!passwordFile || (action !== 'open' && action !== 'seal')) throw new Error('Indiquez le fichier qui contient le mot de passe.');
  const password = (await readFile(resolve(passwordFile), 'utf8')).replace(/\r?\n$/, '');
  if (!password) throw new Error('Le fichier du mot de passe est vide.');

  if (action === 'seal') {
    const files = await readDraft();
    validateArchivedGraphs(files);
    const archive = await sealArchive(files, password);
    const temporary = `${archivePath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(archive), { flag: 'wx' });
      await rename(temporary, archivePath);
    } finally { await rm(temporary, { force: true }); }
    console.log('✓ Contenu chiffré');
  } else {
    const archive = parseSealedArchive(JSON.parse(await readFile(archivePath, 'utf8')));
    const files = await openArchive(archive, password);
    validateArchivedGraphs(files);
    await mkdir(draft, { mode: 0o700 }).catch(error => {
      if (error.code === 'EEXIST') throw new Error('Le dossier private-content existe déjà.');
      throw error;
    });
    for (const [path, content] of Object.entries(files)) {
      const destination = join(draft, path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, Buffer.from(content, 'base64'), { flag: 'wx', mode: 0o600 });
    }
    console.log('✓ Contenu ouvert dans private-content');
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  await main().catch(error => {
    console.error(error instanceof IncorrectAccessCode ? 'Mot de passe incorrect.' : error.message);
    process.exitCode = 1;
  });
}
