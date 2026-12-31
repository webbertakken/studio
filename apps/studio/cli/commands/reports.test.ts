// Rules: docs/specs/012-reports/reports.md, By the command line.
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { base64Of, bytesFromBase64 } from '../../src/shared/kernel'
import type { SeenReport, SeenReports } from '../../src/shared/reports/reportsApi'
import { TokenFile } from '../client/index'
import { runCli } from '../main'

const BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const PNG = bytesFromBase64(BASE64) ?? new Uint8Array()

const REPORT: SeenReport = {
  number: 12,
  id: 'report-12',
  kind: 'bug',
  title: 'The song starts over',
  details: 'I chose a sound.',
  at: '2030-01-02T10:00:00.000Z',
  stands: 'done',
  changed: '2030-01-03T10:00:00.000Z',
  hasPicture: true,
  answers: [
    { by: 'Studio', words: 'It plays on.', at: '2030-01-03T10:00:00.000Z', hasPicture: true },
  ],
  stars: null,
  points: 2,
  isNew: true,
}
const SEEN: SeenReports = {
  isWhole: true,
  points: { all: 6, bug: 6, idea: 0 },
  reports: [{ ...REPORT, number: null, title: 'A new one', stands: 'saved', points: 0 }, REPORT],
  asOf: '2030-01-04T10:00:00.000Z',
}

type Sent = { readonly call: string; readonly body: unknown }

const run = async (...argv: readonly string[]) => {
  const folder = await mkdtemp(join(tmpdir(), 'studio-cli-reports-'))
  const tokenFile = new TokenFile(join(folder, 'token'))
  await tokenFile.write({
    version: 1,
    studio: 'https://studio.test',
    tokenId: 'a1b2c3d4-0000-0000-0000-000000000000',
    label: 'agent-cli',
    accessToken: 'msa_test',
    accessExpiresAt: '2999-01-01T00:00:00.000Z',
    refreshToken: 'msr_test',
    refreshExpiresAt: '2999-01-01T00:00:00.000Z',
  })
  await writeFile(join(folder, 'seen.png'), PNG)
  const [out, error, sent]: [string[], string[], Sent[]] = [[], [], []]
  const code = await runCli(
    [...argv.map((one) => one.replace('FOLDER', folder)), '--studio', 'https://studio.test'],
    {
      out: (text) => out.push(text),
      error: (text) => error.push(text),
      fetchImpl: async (url, init) => {
        const path = (url instanceof Request ? url.url : url.toString()).replace(
          'https://studio.test/api/v1',
          '',
        )
        const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null
        sent.push({ call: `${init?.method} ${path}`, body })
        if (path.endsWith('/picture')) return new Response(PNG)
        if (path.endsWith('/stars')) return new Response(null, { status: 204 })
        return init?.method === 'POST'
          ? Response.json({ id: 'report-1' }, { status: 201 })
          : Response.json(SEEN)
      },
      tokenFile,
      openBrowser: async () => false,
    },
  )
  return { code, out: out.join('\n'), error: error.join('\n'), sent, folder }
}

describe('reports by the command line', () => {
  it('are listed with how each stands', async () => {
    const { out } = await run('reports', 'list')
    expect(out.split('\n')).toEqual([
      '6 points, Sharp Eye',
      '-  saved, on its way  bug  A new one',
      '12  done  bug  The song starts over  2 points',
    ])
  })

  it('are shown with every answer', async () => {
    const { out } = await run('reports', 'show', '12')
    expect(out).toContain('I chose a sound.')
    expect(out).toContain('Studio answered 2030-01-03 10:00, with a picture (--answer 1)')
    expect((await run('reports', 'show', '13')).code).toBe(3)
  })

  it('are sent whole, with the words of an error and a picture', async () => {
    const { code, sent } = await run(
      'reports',
      'send',
      'No machine is told',
      '--idea',
      '--details',
      'It says 409.',
      '--page',
      '/api/v1/jobs',
      '--error',
      '409 conflict',
      '--picture',
      'FOLDER/seen.png',
    )
    expect(code).toBe(0)
    expect(sent).toMatchObject([
      {
        call: 'POST /reports',
        body: {
          kind: 'idea',
          title: 'No machine is told',
          details: 'It says 409.',
          page: '/api/v1/jobs',
          errors: [{ said: '409 conflict' }],
          picture: {
            data: `data:image/png;base64,${BASE64}`,
            source: 'uploaded',
          },
        },
      },
    ])
  })

  it('send nothing with a picture that is none', async () => {
    const { code, sent } = await run('reports', 'send', 'Odd', '--picture', 'FOLDER/gone.png')
    expect([code, sent]).toEqual([2, []])
  })

  it('are rated, and nothing goes out for stars that are none', async () => {
    expect((await run('reports', 'rate', '12', '2', '--words', 'Still.')).sent).toEqual([
      { call: 'POST /reports/12/stars', body: { given: 2, words: 'Still.' } },
    ])
    expect((await run('reports', 'rate', '12', '9')).sent).toEqual([])
  })

  it('give the picture of an answer', async () => {
    const { sent, folder } = await run(
      'reports',
      'picture',
      '12',
      '--answer',
      '1',
      '--to',
      'FOLDER/after.png',
    )
    expect(sent[0]?.call).toBe('GET /reports/12/answers/1/picture')
    expect(base64Of(await readFile(join(folder, 'after.png')))).toBe(BASE64)
  })
})
