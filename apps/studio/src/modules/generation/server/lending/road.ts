/** What the route tells a road of a connection that it let in: the end it is, and whose. */
export const ROAD_HEADERS = { end: 'X-Road-End', worker: 'X-Worker-Id' } as const

/** The connections one machine may have open: far more than its lender program uses. */
export const MOST_CONNECTIONS = 16
