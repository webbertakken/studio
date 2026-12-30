/** Asks Workers AI what `run.ts` hands it (README.md): a binding may ask where a token of the API may not. */
import { TEXT_MODEL } from '../../src/shared/brainstorm/limits'

type Env = { readonly AI: Ai }

export default {
  fetch: async (request: Request, env: Env): Promise<Response> => {
    if (request.method !== 'POST') return new Response('ready')
    const input = await request.json<Parameters<Ai['run']>[1] & { messages: [] }>()
    return Response.json(await env.AI.run(TEXT_MODEL, input))
  },
}
