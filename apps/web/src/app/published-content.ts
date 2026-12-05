import { validateGraph, type InvestigationGraph } from '@affichetonfa/shared-types';
import { decodeBytes, graphDirectory, openArchive, parseSealedArchive, sealedContentUrl, type ArchivedFiles } from './protected-archive';

const imageTypes = new Map([
  ['webp', 'image/webp'], ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['svg', 'image/svg+xml'],
]);
const decoder = new TextDecoder('utf-8', { fatal: true });

export class PublishedContent {
  private readonly urls = new Map<string, string>();
  private readonly graphs = new Map<string, InvestigationGraph>();

  constructor(private readonly files: ArchivedFiles, private readonly base: URL) {}

  graph(id = 'demonstration'): InvestigationGraph | undefined {
    const cached = this.graphs.get(id);
    if (cached) return cached;
    const path = `${graphDirectory}/${id}.json`;
    if (!Object.hasOwn(this.files, path)) return undefined;
    const result = validateGraph(JSON.parse(this.readText(path)));
    if (!result.success || !result.data) throw new Error('Graphe protégé invalide.');
    const graph = result.data;
    for (const node of graph.nodes) {
      if (node.imageUrl) node.imageUrl = this.imageUrl(node.imageUrl, this.base);
    }
    for (const edge of graph.edges) {
      if (edge.illustration) edge.illustration.url = this.imageUrl(edge.illustration.url, this.base);
    }
    this.graphs.set(id, graph);
    return graph;
  }

  pageUrl(path: string): string | undefined {
    if (!path.endsWith('.html') || !Object.hasOwn(this.files, path)) return undefined;
    const previous = this.urls.get(path);
    if (previous) return previous;

    const source = new URL(path, this.base);
    const page = new DOMParser().parseFromString(this.readText(path), 'text/html');
    const policy = page.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src blob: data: https:; base-uri 'none'; form-action 'none'";
    page.head.prepend(policy);
    for (const image of page.querySelectorAll<HTMLImageElement>('img[src]')) image.src = this.imageUrl(image.getAttribute('src')!, source);
    for (const link of page.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      const href = link.getAttribute('href')!;
      if (href.startsWith('#')) continue;
      const url = new URL(href, source);
      if (url.protocol !== 'https:' && url.origin !== this.base.origin) {
        link.removeAttribute('href');
        continue;
      }
      link.href = url.href;
      if (url.origin === this.base.origin) link.target = '_top';
    }
    const url = URL.createObjectURL(new Blob(['<!doctype html>', page.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }));
    this.urls.set(path, url);
    return url;
  }

  videoUrl(path: string): string | undefined {
    if (!path.endsWith('.mp4') || !Object.hasOwn(this.files, path)) return undefined;
    return this.assetUrl(path, 'video/mp4');
  }

  private readText(path: string): string {
    return decoder.decode(decodeBytes(this.files[path]!));
  }

  private imageUrl(path: string, source: URL): string {
    const url = new URL(path, source);
    if (url.origin !== this.base.origin || !url.pathname.startsWith(this.base.pathname)) return url.href;
    const key = decodeURIComponent(url.pathname.slice(this.base.pathname.length));
    const type = imageTypes.get(key.split('.').pop() ?? '');
    if (!type || !Object.hasOwn(this.files, key)) return url.href;
    return this.assetUrl(key, type);
  }

  private assetUrl(path: string, type: string): string {
    const previous = this.urls.get(path);
    if (previous) return previous;
    const url = URL.createObjectURL(new Blob([decodeBytes(this.files[path]!)], { type }));
    this.urls.set(path, url);
    return url;
  }
}

export async function unlockPublishedContent(password: string, base = new URL(document.baseURI)): Promise<PublishedContent> {
  if (!globalThis.crypto?.subtle) throw new Error('Le déverrouillage nécessite une connexion HTTPS.');
  const response = await fetch(new URL(sealedContentUrl, base), { cache: 'no-store' });
  if (!response.ok) throw new Error('Le contenu protégé est indisponible.');
  const archive = parseSealedArchive(await response.json());
  const content = new PublishedContent(await openArchive(archive, password), base);
  if (!content.graph()) throw new Error('Le graphe est indisponible.');
  return content;
}
