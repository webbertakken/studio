import { describe, expect, it } from 'vitest'
import { hostedClientsOf } from './clients'
import { fakeFetch } from './fakeFetch'

describe('hostedClientsOf', () => {
  it('has a client only for a provider with a key', () => {
    expect(Object.keys(hostedClientsOf({ MODE: 'production' }))).toEqual([])
    expect(Object.keys(hostedClientsOf({ BFL_API_KEY: '  ' }))).toEqual([])
    expect(Object.keys(hostedClientsOf({ BFL_API_KEY: 'k', REPLICATE_API_TOKEN: 't' }))).toEqual([
      'bfl',
      'replicate',
    ])
  })

  it('points at the fake provider in development', async () => {
    const network = fakeFetch()
    network.on(
      'GET',
      'http://127.0.0.1:5230/bfl/v1/get_result?id=t',
      Response.json({ status: 'Pending' }),
    )
    const { bfl } = hostedClientsOf(
      { MODE: 'development', BFL_API_KEY: 'k', BFL_API_BASE: 'http://127.0.0.1:5230/bfl/v1' },
      network.fetch,
    )

    await bfl?.poll({ taskId: 't', pollingUrl: null })

    expect(network.requests[0]?.url).toBe('http://127.0.0.1:5230/bfl/v1/get_result?id=t')
  })

  it('ignores a base override outside development', async () => {
    const network = fakeFetch()
    network.on('GET', 'https://api.bfl.ai/v1/get_result?id=t', Response.json({ status: 'Pending' }))
    const { bfl } = hostedClientsOf(
      { MODE: 'production', BFL_API_KEY: 'k', BFL_API_BASE: 'http://127.0.0.1:5230/bfl/v1' },
      network.fetch,
    )

    await bfl?.poll({ taskId: 't', pollingUrl: null })

    expect(network.requests[0]?.url).toBe('https://api.bfl.ai/v1/get_result?id=t')
  })
})
