import { describe, expect, it } from 'vitest'
import { ApiRefusal } from '../errors'
import { strangerFields } from './strangerBody'

const sent = (body: BodyInit) => new Request('https://studio.test', { method: 'POST', body })

describe('strangerFields', () => {
  it('are those of a small JSON object', async () => {
    expect(await strangerFields(sent('{"label":"desk"}'))).toEqual({ label: 'desk' })
  })

  it('are none for a body that is no JSON object', async () => {
    expect(await strangerFields(sent('[1]'))).toEqual({})
    expect(await strangerFields(sent('desk'))).toEqual({})
  })

  it('are refused past the ceiling', async () => {
    const refusal = await strangerFields(sent(`{"label":"${'x'.repeat(5_000)}"}`)).catch(
      (error: unknown) => error,
    )
    expect(refusal).toBeInstanceOf(ApiRefusal)
    expect(refusal).toMatchObject({ status: 413 })
  })
})
