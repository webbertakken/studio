/**
 * A scripted `fetch` for the provider client tests: each answer is matched by method and URL, every
 * request is recorded, and an unmatched request fails the test loudly. Test-only.
 */

type RecordedRequest = {
  readonly method: string
  readonly url: string
  readonly headers: Headers
  readonly body: RequestInit['body']
}

type Answer = Response | (() => Response) | Error

type Route = { readonly method: string; readonly url: string | RegExp; readonly answer: Answer }

export const fakeFetch = () => {
  const routes: Route[] = []
  const requests: RecordedRequest[] = []
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input
    const method = (init.method ?? 'GET').toUpperCase()
    requests.push({ method, url, headers: new Headers(init.headers), body: init.body })
    const index = routes.findIndex(
      (route) =>
        route.method === method &&
        (typeof route.url === 'string' ? route.url === url : route.url.test(url)),
    )
    const route = routes[index]
    if (!route) throw new Error(`fakeFetch: no answer for ${method} ${url}`)
    routes.splice(index, 1)
    if (route.answer instanceof Error) throw route.answer
    return typeof route.answer === 'function' ? route.answer() : route.answer
  }) as typeof fetch
  return {
    fetch: fetcher,
    requests,
    /** Answer the next matching request once. */
    on: (method: string, url: string | RegExp, answer: Answer) => {
      routes.push({ method, url, answer })
    },
    pending: () => routes.length,
  }
}
