import { describe, expect, it } from 'vitest';
import { IncorrectAccessCode, openArchive, parseSealedArchive, sealArchive } from '../apps/web/src/app/protected-archive';

describe('contenu protégé', () => {
  it('authentifie le mot de passe et détecte les modifications de l’archive', async () => {
    const files = { 'dossiers/exemple.html': btoa('<p>Document de test</p>') };
    const password = 'code de test';
    const sealed = parseSealedArchive(await sealArchive(files, password));
    expect(await openArchive(sealed, password)).toEqual(files);
    await expect(openArchive(sealed, 'mauvais code')).rejects.toBeInstanceOf(IncorrectAccessCode);
    await expect(openArchive({ ...sealed, pages: [] }, password)).rejects.toBeInstanceOf(IncorrectAccessCode);
    const tampered = `${sealed.ciphertext[0] === 'A' ? 'B' : 'A'}${sealed.ciphertext.slice(1)}`;
    await expect(openArchive({ ...sealed, ciphertext: tampered }, password)).rejects.toBeInstanceOf(IncorrectAccessCode);
    expect((await sealArchive(files, password)).ciphertext).not.toEqual(sealed.ciphertext);
  });
});
