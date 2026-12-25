/** What every tab of a game asks of the browser. */

export const fetchBytes = async (url: string): Promise<ArrayBuffer> => {
  const answer = await fetch(url, { credentials: 'same-origin' })
  if (!answer.ok) throw new Error(`${answer.status}`)
  return answer.arrayBuffer()
}

export const after = (milliseconds: number, run: () => void): (() => void) => {
  const timer = setTimeout(run, milliseconds)
  return () => clearTimeout(timer)
}
