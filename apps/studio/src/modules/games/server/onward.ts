/** The first after `after` that is wanted: on through the older ones, then round from the newest. */
export const onwardFrom = <One extends { readonly item: string }>(
  newestFirst: readonly One[],
  after: string | null,
  isWanted: (one: One) => boolean,
): One | undefined => {
  const here = newestFirst.findIndex(({ item }) => item === after)
  return [...newestFirst.slice(here + 1), ...newestFirst.slice(0, Math.max(here, 0))].find(isWanted)
}
