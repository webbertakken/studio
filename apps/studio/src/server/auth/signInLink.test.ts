// Rules: architecture.md (Auth; Admission; Sign-in link by e-mail).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OWNER_EMAIL, type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'
import { SIGN_IN_SENDER } from './signInLink'

type Sent = {
  readonly from: string
  readonly to: string
  readonly text: string
  readonly html: string
}

const fakeMail = () => {
  const sent: Sent[] = []
  const binding = {
    send: vi.fn(async (message: Sent) => {
      sent.push(message)
      return { messageId: `m${sent.length}` }
    }),
  }
  return { sent, binding: binding as unknown as SendEmail }
}

const allowAll = { limit: async () => ({ success: true }) } as unknown as RateLimit

let studio: StudioWorker | undefined

afterEach(async () => {
  await studio?.dispose()
  studio = undefined
})

const askForLink = (worker: StudioWorker, email: string) =>
  worker.request('/api/auth/sign-in/magic-link', {
    method: 'POST',
    body: JSON.stringify({ email, callbackURL: '/' }),
  })

const linkIn = (message: Sent | undefined): string => {
  const found = /https?:\/\/\S+magic-link\/verify\?token=[^\s"<]+/.exec(message?.text ?? '')
  if (!found) throw new Error('no link in the mail')
  return found[0]
}

describe('the sign-in link by e-mail', () => {
  it('mails the owner to be a link that signs them in as the owner', async () => {
    const mail = fakeMail()
    studio = await startStudioWorker({ SIGN_IN_EMAIL: mail.binding, SIGN_IN_RATE_LIMIT: allowAll })
    expect((await askForLink(studio, OWNER_EMAIL)).status).toBe(200)
    expect(mail.sent).toHaveLength(1)
    expect(mail.sent[0]?.from).toBe(SIGN_IN_SENDER)
    expect(mail.sent[0]?.to).toBe(OWNER_EMAIL)

    const link = new URL(linkIn(mail.sent[0]))
    const opened = await studio.request(`${link.pathname}${link.search}`)
    expect(opened.status).toBe(302)
    const cookie = opened.headers.get('set-cookie')?.split(';')[0] ?? ''
    const me = await studio.request('/api/v1/me', { cookie })
    expect(me.status).toBe(200)
    expect((await me.json<{ role: string }>()).role).toBe('owner')
  })

  it('sends nothing to an e-mail admission would refuse, and answers the same', async () => {
    const mail = fakeMail()
    studio = await startStudioWorker({ SIGN_IN_EMAIL: mail.binding, SIGN_IN_RATE_LIMIT: allowAll })
    const answer = await askForLink(studio, 'stranger@elsewhere.test')
    expect(answer.status).toBe(200)
    expect(mail.sent).toHaveLength(0)
  })

  it('mails an invited e-mail, which joins with the invite role', async () => {
    const mail = fakeMail()
    studio = await startStudioWorker({ SIGN_IN_EMAIL: mail.binding, SIGN_IN_RATE_LIMIT: allowAll })
    const owner = await studio.signIn(OWNER_EMAIL)
    await studio.request('/api/v1/invites', {
      method: 'POST',
      cookie: owner,
      body: JSON.stringify({ email: 'ana@studio.test', role: 'member' }),
    })
    await askForLink(studio, 'Ana@Studio.test')
    expect(mail.sent.map((message) => message.to)).toEqual(['ana@studio.test'])
    const link = new URL(linkIn(mail.sent[0]))
    const opened = await studio.request(`${link.pathname}${link.search}`)
    const cookie = opened.headers.get('set-cookie')?.split(';')[0] ?? ''
    expect(
      (await (await studio.request('/api/v1/me', { cookie })).json<{ role: string }>()).role,
    ).toBe('member')
  })

  it('sends nothing past the limit for an e-mail', async () => {
    const mail = fakeMail()
    const limited = { limit: async () => ({ success: false }) } as unknown as RateLimit
    studio = await startStudioWorker({ SIGN_IN_EMAIL: mail.binding, SIGN_IN_RATE_LIMIT: limited })
    expect((await askForLink(studio, OWNER_EMAIL)).status).toBe(200)
    expect(mail.sent).toHaveLength(0)
  })

  it('offers no link without the mail binding, and says which ways in there are', async () => {
    studio = await startStudioWorker({ SIGN_IN_EMAIL: undefined })
    expect((await askForLink(studio, OWNER_EMAIL)).status).toBe(404)
    const methods = await studio.request('/api/v1/sign-in/methods')
    expect(await methods.json()).toEqual({ google: false, email: false })
  })

  it('says the e-mail way is there with the binding', async () => {
    studio = await startStudioWorker({ SIGN_IN_EMAIL: fakeMail().binding })
    const methods = await studio.request('/api/v1/sign-in/methods')
    expect(await methods.json()).toEqual({ google: false, email: true })
  })
})
