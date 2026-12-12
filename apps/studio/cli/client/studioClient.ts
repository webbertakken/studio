/**
 * The one client for the studio's HTTP API, used by `yarn studio` and every lab script
 * (docs/specs/015-studio/agent-access.md#the-studio-cli). It authenticates with a token source (an
 * agent session, or a local studio's development bypass), retries once after the studio refuses a
 * token, and throws a `StudioError` an agent can correct from.
 */

import type { Decoder } from '../../src/shared/kernel'
import type { TokenSource } from './agentSession'
import { errorFromResponse, readAnswer, StudioError } from './errors'

type Body =
  | { readonly json: unknown }
  | { readonly form: FormData }
  | { readonly bytes: Uint8Array; readonly contentType: string }
  | null

export class StudioClient {
  readonly baseUrl: string
  private readonly tokens: TokenSource
  private readonly fetchImpl: typeof fetch

  constructor(baseUrl: string, tokens: TokenSource, fetchImpl: typeof fetch = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.tokens = tokens
    this.fetchImpl = fetchImpl
  }

  /** One request; a refused token is refreshed and the request sent once more. */
  async request(method: string, path: string, body: Body = null): Promise<Response> {
    const url = path.startsWith('http') ? path : `${this.baseUrl}${path}`
    const send = async () => {
      const headers: Record<string, string> = { authorization: `Bearer ${await this.tokens.get()}` }
      let payload: string | FormData | Uint8Array<ArrayBuffer> | undefined
      if (body && 'json' in body) {
        headers['content-type'] = 'application/json'
        payload = JSON.stringify(body.json)
      } else if (body && 'bytes' in body) {
        headers['content-type'] = body.contentType
        payload = new Uint8Array(body.bytes)
      } else if (body) {
        payload = body.form
      }
      try {
        return await this.fetchImpl(url, {
          method,
          headers,
          ...(payload === undefined ? {} : { body: payload }),
        })
      } catch (error) {
        throw new StudioError(
          'network',
          `${method} ${path}: the studio could not be reached (${String(error)})`,
        )
      }
    }
    let response = await send()
    if (response.status === 401 && this.tokens.invalidate) {
      this.tokens.invalidate()
      response = await send()
    }
    if (!response.ok) throw await errorFromResponse(method, path, response)
    return response
  }

  /** GET `path`, its answer read through `decoder`. */
  async getJson<T>(path: string, decoder: Decoder<T>): Promise<T> {
    return readAnswer(await this.request('GET', path), decoder, `GET ${path}`)
  }

  async postJson<T>(path: string, body: unknown, decoder: Decoder<T>): Promise<T> {
    return readAnswer(await this.request('POST', path, { json: body }), decoder, `POST ${path}`)
  }

  async putJson<T>(path: string, body: unknown, decoder: Decoder<T>): Promise<T> {
    return readAnswer(await this.request('PUT', path, { json: body }), decoder, `PUT ${path}`)
  }

  async patchJson<T>(path: string, body: unknown, decoder: Decoder<T>): Promise<T> {
    return readAnswer(await this.request('PATCH', path, { json: body }), decoder, `PATCH ${path}`)
  }

  async deleteJson<T>(path: string, decoder: Decoder<T>, body?: unknown): Promise<T> {
    const sent = body === undefined ? null : { json: body }
    return readAnswer(await this.request('DELETE', path, sent), decoder, `DELETE ${path}`)
  }

  /** PUT raw bytes, such as a picture, with their content type. */
  async putBytes<T>(
    path: string,
    picture: { readonly bytes: Uint8Array; readonly contentType: string },
    decoder: Decoder<T>,
  ): Promise<T> {
    return readAnswer(await this.request('PUT', path, picture), decoder, `PUT ${path}`)
  }

  async postMultipart<T>(path: string, form: FormData, decoder: Decoder<T>): Promise<T> {
    return readAnswer(await this.request('POST', path, { form }), decoder, `POST ${path}`)
  }

  /**
   * Download an asset (auth header sent; public routes ignore it). Accepts a relative path or an
   * absolute URL (stored paths are relative, but `originalPath` may already be absolute).
   */
  async download(path: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.request('GET', path)).arrayBuffer())
  }
}
