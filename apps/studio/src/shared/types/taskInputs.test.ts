import { describe, expect, it } from 'vitest'
import { TaskInputs } from './taskInputs'

describe('TaskInputs (worker-pool.md, "Dispatch")', () => {
  it('reads the names a worker declares for each kind', () => {
    expect(TaskInputs.parse({ sound: ['initAudioUrl'], image: [] })).toEqual({
      sound: ['initAudioUrl'],
      image: [],
    })
  })

  it.each([undefined, null, 'sound', ['initAudioUrl'], { sound: 'initAudioUrl' }, { sound: [1] }])(
    'reads nothing from %j',
    (value) => {
      expect(TaskInputs.parse(value)).toBeUndefined()
    },
  )
})
