export const sealedContentUrl = 'protected-content.json';
export const graphDirectory = 'data/v1/graphs';
export const protectedDirectories = [graphDirectory, 'dossiers', 'assets/nodes'];

export type ArchivedFiles = Record<string, string>;
export interface SealedArchive {
  version: 1;
  pages: string[];
  salt: string;
  iv: string;
  ciphertext: string;
}

const iterations = 600_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export class IncorrectAccessCode extends Error {}

export function isProtectedPath(path: string): boolean {
  return protectedDirectories.some(directory => path.startsWith(`${directory}/`)) &&
    path.split('/').every(part => /^[a-z0-9][a-z0-9_.-]*$/i.test(part));
}

export function decodeBytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

function encodeBytes(bytes: Uint8Array): string {
  let text = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(text);
}

export function parseSealedArchive(value: unknown): SealedArchive {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Archive invalide.');
  const { version, pages, salt, iv, ciphertext } = value as Record<string, unknown>;
  if (version !== 1 || typeof salt !== 'string' || typeof iv !== 'string' || typeof ciphertext !== 'string' ||
    decodeBytes(salt).length !== 16 || decodeBytes(iv).length !== 12 || decodeBytes(ciphertext).length <= 16) {
    throw new Error('Archive invalide.');
  }
  if (!Array.isArray(pages) || !pages.every((path): path is string => typeof path === 'string' && isProtectedPath(path) && path.endsWith('.html')) ||
    new Set(pages).size !== pages.length) throw new Error('Liste de pages invalide.');
  return { version, pages, salt, iv, ciphertext };
}

function parseArchivedFiles(value: unknown): ArchivedFiles {
  if (typeof value !== 'object' || value === null || Array.isArray(value) ||
    !Object.entries(value).every(([path, bytes]) => isProtectedPath(path) && typeof bytes === 'string')) {
    throw new Error('Fichiers protégés invalides.');
  }
  return value as ArchivedFiles;
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, [usage]);
}

export async function sealArchive(files: ArchivedFiles, password: string): Promise<SealedArchive> {
  const pages = Object.keys(parseArchivedFiles(files)).filter(path => path.endsWith('.html')).sort();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, 'encrypt');
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(JSON.stringify(pages)) }, key, encoder.encode(JSON.stringify(files)));
  return { version: 1, pages, salt: encodeBytes(salt), iv: encodeBytes(iv), ciphertext: encodeBytes(new Uint8Array(ciphertext)) };
}

export async function openArchive(archive: SealedArchive, password: string): Promise<ArchivedFiles> {
  const key = await deriveKey(password, decodeBytes(archive.salt), 'decrypt');
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decodeBytes(archive.iv), additionalData: encoder.encode(JSON.stringify(archive.pages)) }, key, decodeBytes(archive.ciphertext));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'OperationError') throw new IncorrectAccessCode();
    throw error;
  }
  return parseArchivedFiles(JSON.parse(decoder.decode(plaintext)));
}
