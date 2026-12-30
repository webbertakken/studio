/**
 * The road between the machines that lend their processor and the one they lend to
 * (worker-pool.md, Lending): one object for each machine that is lent to. It joins two connections
 * and reads neither. What goes along is encrypted between the two machines.
 *
 * It holds nothing itself, so it sleeps between two messages: which connection belongs to which
 * stands in the tags of the sockets, and no timer runs. A connection that nobody comes for is ended
 * by the machine that opened it.
 */
import { DurableObject } from 'cloudflare:workers'
import type { GraphicsEnv } from '../types'
import { MOST_CONNECTIONS, ROAD_HEADERS } from './road'

const MAIN = 'main'
const lenderTag = (worker: string): string => `lender:${worker}`
const endTag = (connection: string, end: 'lend' | 'main'): string => `${end}:${connection}`

const refused = (status: number, code: string): Response =>
  Response.json({ error: code, code }, { status })

export class LendingRoad extends DurableObject {
  constructor(ctx: DurableObjectState, env: GraphicsEnv) {
    super(ctx, env)
    // Answered while the object sleeps, and never passed on.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  override fetch(request: Request): Response {
    const worker = request.headers.get(ROAD_HEADERS.worker) ?? ''
    const [end, connection = ''] = (request.headers.get(ROAD_HEADERS.end) ?? '').split('/')
    if (request.method === 'DELETE') return this.endFor(worker)
    if (end === 'lend') return this.lend(worker)
    return connection === '' ? this.wait() : this.join(connection)
  }

  /** The main waits here, and is told of each connection to it. */
  private wait(): Response {
    // One that came back is there before the studio knows that its last connection broke.
    for (const before of this.ctx.getWebSockets(MAIN)) finish(before, 4003, 'replaced')
    return this.accept([MAIN]).response
  }

  private lend(worker: string): Response {
    const [main] = this.ctx.getWebSockets(MAIN).filter(isOpen)
    if (main === undefined) return refused(503, 'main-away')
    if (this.ctx.getWebSockets(lenderTag(worker)).length >= MOST_CONNECTIONS) {
      return refused(429, 'too-many')
    }
    const connection = crypto.randomUUID()
    const theirs = endTag(connection, 'main')
    const { response } = this.accept([lenderTag(worker), endTag(connection, 'lend')], theirs)
    main.send(JSON.stringify({ open: connection, lender: worker }))
    return response
  }

  /** The main comes for a connection. */
  private join(connection: string): Response {
    const theirs = endTag(connection, 'lend')
    const [lender] = this.ctx.getWebSockets(theirs).filter(isOpen)
    const isTaken = this.ctx.getWebSockets(endTag(connection, 'main')).length > 0
    if (lender === undefined || isTaken) return refused(404, 'no-such-connection')
    const { server, response } = this.accept([endTag(connection, 'main')], theirs)
    for (const socket of [lender, server]) socket.send('{"joined":true}')
    return response
  }

  /** A machine that may lend no more has no connection left. */
  private endFor(worker: string): Response {
    for (const socket of this.ctx.getWebSockets(lenderTag(worker))) {
      const other = this.otherEnd(socket)
      finish(socket, 1008, 'not-allowed')
      finish(other, 1000, 'left')
    }
    return new Response(null, { status: 204 })
  }

  /** `theirs` is the tag of the other end; the main's waiting connection has none. */
  private accept(tags: string[], theirs?: string): { server: WebSocket; response: Response } {
    const pair = new WebSocketPair()
    const [client, server] = [pair[0], pair[1]]
    this.ctx.acceptWebSocket(server, tags)
    server.serializeAttachment(theirs)
    return { server, response: new Response(null, { status: 101, webSocket: client }) }
  }

  private otherEnd(socket: WebSocket): WebSocket | undefined {
    const theirs: unknown = socket.deserializeAttachment()
    return typeof theirs === 'string' ? this.ctx.getWebSockets(theirs).find(isOpen) : undefined
  }

  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (this.ctx.getTags(socket).includes(MAIN)) return // it only listens where it waits
    const other = this.otherEnd(socket)
    // Nothing is held for one that is not there yet, or is there no more.
    if (other === undefined) finish(socket, 1000, 'nobody-there')
    else other.send(message)
  }

  override webSocketClose(socket: WebSocket): void {
    finish(this.otherEnd(socket), 1000, 'left')
  }

  override webSocketError(socket: WebSocket): void {
    finish(this.otherEnd(socket), 1000, 'left')
  }
}

const isOpen = (socket: WebSocket): boolean => socket.readyState === WebSocket.OPEN

/** End a connection, and say so first: a client hears of a close only once its TCP connection ends,
 *  which may be long after. */
function finish(socket: WebSocket | undefined, code: number, why: string): void {
  if (socket === undefined || !isOpen(socket)) return
  socket.send(JSON.stringify({ ended: why }))
  socket.close(code, why)
}
