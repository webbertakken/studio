import { describe, expect, it } from 'vitest'
import { decodeAutoRegisterRequest, decodeWorkerTaskPayload } from './workerDecoders'

const capabilities = {
  machineName: 'weaver',
  username: 'webber',
  agentVersion: '1.2.3',
  engine: 'comfy',
  vramTotalGb: 24,
  vramThresholdGb: 20,
  autoEnabled: true,
  autoStart: false,
  supportedModels: ['flux'],
  taskKinds: ['image', 'llm'],
  userPresence: 'idle',
}

describe('decodeAutoRegisterRequest', () => {
  const request = {
    installId: 'install-1',
    registrationSecretHash: 'a'.repeat(64),
    label: 'Desk',
    capabilities,
    userAgent: 'studio-worker/1.2.3',
  }

  it('decodes a registration', () => {
    expect(decodeAutoRegisterRequest(request)).toEqual({ ok: true, value: request })
  })

  it('reads an older worker without the newer capabilities', () => {
    const { taskKinds: _taskKinds, userPresence: _userPresence, ...older } = capabilities
    expect(decodeAutoRegisterRequest({ ...request, capabilities: older }).ok).toBe(true)
  })

  it('reads a newer worker: a task kind or presence this build does not know is dropped', () => {
    const newer = { ...capabilities, taskKinds: ['image', 'teleport'], userPresence: 'away' }
    const { userPresence: _userPresence, ...known } = capabilities
    expect(decodeAutoRegisterRequest({ ...request, capabilities: newer })).toEqual({
      ok: true,
      value: { ...request, capabilities: { ...known, taskKinds: ['image'] } },
    })
  })

  it.each([
    [{ ...request, installId: undefined }],
    [{ ...request, capabilities: undefined }],
    [{ ...request, capabilities: { ...capabilities, taskKinds: 'image' } }],
    [{ ...request, userAgent: 7 }],
    [null],
  ])('refuses %o', (body) => {
    expect(decodeAutoRegisterRequest(body).ok).toBe(false)
  })
})

describe('decodeWorkerTaskPayload', () => {
  it.each([
    [{ kind: 'image', prompt: 'a fox', width: 1024, seed: 7 }],
    [
      {
        kind: 'llm',
        messages: [{ role: 'user', content: 'hi' }],
        reasoning: 'low',
        jsonSchema: { type: 'object' },
      },
    ],
    [{ kind: 'audio_stt', inputUrl: 'https://x/a.wav', timestamps: 'word' }],
    [{ kind: 'audio_tts', text: 'hello', speed: 1 }],
    [{ kind: 'video', prompt: 'waves', seconds: 4 }],
    [{ kind: 'mesh', imageUrl: 'https://x/run/input', seed: 1, ext: 'glb' }],
    [{ kind: 'svg', imageUrl: 'https://x/run/input', ext: 'svg' }],
    [{ kind: 'svg', imageUrl: 'https://x/run/input', temperature: 0.6, ext: 'svg' }],
    [
      {
        kind: 'model_convert',
        source: `hf:zarqankhn/quickdraw-345-tflite@${'f'.repeat(40)}`,
        file: 'quickdraw_model_int8.tflite',
        labels: 'labels.txt',
        converter: 'tf2onnx',
        opset: 13,
        gateSet: { dataset: 'quickdraw-raw', drawingsPerWord: 100, seed: 3577 },
        recipe: 'quickdraw-issue-19',
        polarities: ['inkOnDark', 'darkOnLight'],
        referenceCount: 20,
      },
    ],
    [
      {
        kind: 'sound',
        prompt: 'a diesel engine idling',
        seconds: 5,
        seed: 42,
        loop: true,
        ext: 'wav',
      },
    ],
  ])('decodes %o exactly', (payload) => {
    expect(decodeWorkerTaskPayload(payload)).toEqual({ ok: true, value: payload })
  })

  it.each([
    [{ kind: 'image' }],
    [{ kind: 'llm', messages: [{ role: 'user' }] }],
    [{ kind: 'audio_stt', inputUrl: 'x', timestamps: 'syllable' }],
    [{ kind: 'hologram', prompt: 'x' }],
    [{ kind: 'mesh' }],
    [{ kind: 'mesh', imageUrl: 'https://x/run/input', ext: 'obj' }],
    [{ kind: 'svg' }],
    [{ kind: 'svg', imageUrl: 'https://x/run/input', ext: 'png' }],
    [{ kind: 'svg', imageUrl: 'https://x/run/input', temperature: 1.5 }],
    [{ kind: 'svg', imageUrl: 'https://x/run/input', temperature: -0.1 }],
    [{ kind: 'model_convert', source: 'hf:a/b@main', file: 'm.tflite' }],
    [{ kind: 'sound', prompt: ' ' }],
    [{ kind: 'sound', prompt: 'a click', ext: 'mp3' }],
    [{}],
  ])('refuses %o', (payload) => {
    expect(decodeWorkerTaskPayload(payload).ok).toBe(false)
  })
})
