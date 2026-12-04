import type { InvestigationGraph } from '@affichetonfa/shared-types';
import { IncorrectAccessCode } from '../../apps/web/src/app/protected-archive';
import { unlockPublishedContent } from '../../apps/web/src/app/published-content';

interface StandaloneBoard extends HTMLElement {
  graph?: InvestigationGraph;
  resetCamera(): void;
}

const lock = document.querySelector('main')!;
const form = lock.querySelector('form')!;
const field = form.querySelector('input')!;
const button = form.querySelector('button')!;
const status = form.querySelector('p')!;

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled || !field.value) return;
  const password = field.value;
  field.value = '';
  button.disabled = true;
  button.textContent = 'Déverrouillage…';
  status.hidden = true;
  try {
    const content = await unlockPublishedContent(password, new URL('../../', document.baseURI));
    const example = document.querySelector<HTMLTemplateElement>('#example')!.content.cloneNode(true) as DocumentFragment;
    await customElements.whenDefined('investigation-board');
    const board = example.querySelector<StandaloneBoard>('investigation-board')!;
    example.querySelector('#reset')!.addEventListener('click', () => board.resetCamera());
    lock.replaceWith(example);
    board.graph = content.graph();
  } catch (error) {
    status.textContent = error instanceof IncorrectAccessCode ? 'Mot de passe incorrect.' : 'Impossible d’ouvrir le contenu protégé.';
    status.hidden = false;
    field.focus();
  } finally {
    button.textContent = 'Déverrouiller';
    button.disabled = false;
  }
});
