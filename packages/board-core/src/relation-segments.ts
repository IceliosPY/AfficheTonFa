import type { Vector3 } from 'three';

export function relationSegments(positions: ReadonlyArray<Vector3 | undefined>): Array<[Vector3, Vector3]> {
  const [source, target, third] = positions;
  if (!source || !target) return [];
  if (positions.length === 2) return [[source, target]];
  if (!third) return [];

  const junction = source.clone().add(target).add(third).multiplyScalar(1 / 3);
  return [[source, junction], [target, junction], [third, junction]];
}
