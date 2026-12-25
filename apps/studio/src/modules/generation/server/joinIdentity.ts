/**
 * What tells a computer that asks to join from any other (worker-pool.md, Joining the pool). Every name in a request
 * is the asker's own word; only the code, which the studio-worker shows as well, says which computer asks.
 */

/** The first studio-worker that shows the code of its request while it waits. */
const SHOWS_CODE_SINCE = [0, 4, 69] as const

/** Whether a studio-worker of this version shows its code; a version nobody can read shows none. */
export const showsCode = (agentVersion: string): boolean => {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(agentVersion)?.slice(1).map(Number)
  if (!parts) return false
  const difference = SHOWS_CODE_SINCE.map((since, index) => (parts[index] ?? 0) - since).find(
    (step) => step !== 0,
  )
  return (difference ?? 0) >= 0
}

/** A name as a reader takes it in: whatever its case, its spaces, its width and the letters nobody sees. */
const readName = (name: string): string =>
  name
    .normalize('NFKC')
    .replaceAll(/[\p{Cc}\p{Cf}\s]/gu, '')
    .toLowerCase()

/** The machines whose name a request gives as its own, in its machine name or its label. */
export const machinesNamedIn = <Machine extends { readonly machineName: string }>(
  request: { readonly machineName: string; readonly label: string | null },
  machines: readonly Machine[],
): Machine[] => {
  const given = new Set([request.machineName, request.label ?? request.machineName].map(readName))
  return machines.filter((machine) => given.has(readName(machine.machineName)))
}
