// Serves the repository's files on loopback for the Explore sketches: `bun serve.ts`, then http://127.0.0.1:5310/prototypes/explore/#a
const root = new URL('../../', import.meta.url).pathname
Bun.serve({
  hostname: '127.0.0.1',
  port: 5310,
  async fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname)
    if (path.includes('..')) return new Response('no', { status: 400 })
    const file = Bun.file(`${root}${path.endsWith('/') ? `${path}index.html` : path}`)
    return (await file.exists()) ? new Response(file) : new Response('not found', { status: 404 })
  },
})
console.log('Explore sketches on http://127.0.0.1:5310/prototypes/explore/#a')
