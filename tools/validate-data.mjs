import { readFile } from 'node:fs/promises';
import { parseSealedArchive, sealedContentUrl } from '../apps/web/src/app/protected-archive.ts';
import { readDraft, validateArchivedGraphs } from './protected-content.mjs';

const archive = new URL(`../apps/web/public/${sealedContentUrl}`, import.meta.url);
parseSealedArchive(JSON.parse(await readFile(archive, 'utf8')));
console.log('✓ Enveloppe du contenu protégé');

const files = await readDraft();
if (Object.keys(files).length) validateArchivedGraphs(files);
