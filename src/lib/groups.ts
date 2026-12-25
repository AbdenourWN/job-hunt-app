/** A list cut into groups of `size`, in order: [1, 2, 3] by 2 gives [1, 2] and [3]. */
export function inGroups<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
