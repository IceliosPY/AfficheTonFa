import type { GraphNode } from '@affichetonfa/shared-types';

export function matchesNodeQuery(node: GraphNode, query: string): boolean {
  if (!query) return true;
  const information = (node.informationSections ?? [])
    .flatMap((section) => [section.title, ...section.items.flatMap((item) => [item.label, item.value])]);
  const searchableText = [node.label, ...(node.aliases ?? []), node.summary, node.description, ...(node.tags ?? []), ...information];
  return searchableText.join(' ').toLocaleLowerCase('fr').includes(query);
}
