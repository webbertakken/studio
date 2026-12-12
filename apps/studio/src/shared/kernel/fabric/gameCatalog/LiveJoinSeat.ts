export const LIVE_JOIN_SEATS = ['spectator', 'activePlayer'] as const
/** The seat a player receives when joining a room whose match is live. */
export type LiveJoinSeat = (typeof LIVE_JOIN_SEATS)[number]
