/**
 * Reflex for a studio in development (docs/specs/012-reports/reports.md, Reflex): it takes reports and answers for them, in
 * memory. With REFLEX_PROJECT and REFLEX_SITE_KEY of .dev.vars.example the studio hands its reports over here.
 * Its makers answer by `POST /answer` with { number, words, version, points, picture }, and take one in hand by `POST /take`.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { text } from 'node:stream/consumers'
import { z } from 'zod'
import { answerTold, createFakeReflex } from '../src/test/worker/fakeReflex.ts'

const PORT = Number(process.env['FAKE_REFLEX_PORT'] ?? 5490)
const ORIGIN = `http://127.0.0.1:${PORT}`

const reflex = createFakeReflex({ project: `${ORIGIN}/takken/studio`, key: 'key-of-the-sites' })

const numbered = z.object({ number: z.number().int() })

const answered = async (request: IncomingMessage): Promise<Response> => {
  const body = await text(request)
  const said = (): unknown => JSON.parse(body)
  if (request.url === '/answer') {
    const { number, ...answer } = answerTold.extend(numbered.shape).parse(said())
    reflex.answer(number, answer)
    return new Response(null, { status: 204 })
  }
  if (request.url === '/take') {
    reflex.takeInHand(numbered.parse(said()).number)
    return new Response(null, { status: 204 })
  }
  if (request.url === '/reports') return Response.json(reflex.reports())
  const method = request.method ?? 'GET'
  return reflex.fetch(
    new Request(`${ORIGIN}${request.url ?? '/'}`, {
      method,
      headers: { authorization: request.headers.authorization ?? '' },
      ...(method === 'POST' && { body }),
    }),
  )
}

const serve = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  const answer = await answered(request).catch(
    (error: unknown) => new Response(String(error), { status: 500 }),
  )
  response.writeHead(answer.status, Object.fromEntries(answer.headers))
  response.end(new Uint8Array(await answer.arrayBuffer()))
  process.stdout.write(`${request.method} ${request.url} ${answer.status}\n`)
}

createServer((request, response) => void serve(request, response)).listen(PORT, '127.0.0.1', () =>
  process.stdout.write(`Reflex is played at ${ORIGIN}\n`),
)
