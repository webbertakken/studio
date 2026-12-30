/**
 * `auth login | status | logout` (docs/specs/015-studio/agent-access.md#signing-in): sign in through
 * the browser, describe the stored token (never print it), and revoke it.
 */

import { decodeAccessMe } from '../../src/shared/agentAccess/index'
import { Codec } from '../../src/shared/kernel'
import { deviceLogin, storedFrom, StudioError } from '../client/index'
import { shortId, when } from '../output'
import { textFlag, type Command } from '../registry'

export const authCommands: ReadonlyArray<Command> = [
  {
    path: ['auth', 'login'],
    usage: '[--label <name>]',
    summary: 'sign in through the browser; stores a token (STUDIO_TOKEN_FILE says where)',
    flags: { label: 'how the token is named in the studio (default agent-cli)' },
    run: async (context) => {
      const label = textFlag(context, 'label') ?? undefined
      await context.tokenFile.prove()
      const grant = await deviceLogin({
        studio: context.studio,
        label,
        fetchImpl: context.fetchImpl,
        onStart: async (start) => {
          const opened = await context.openBrowser(start.verificationUrl)
          context.say(`Approve code ${start.userCode} in the studio: ${start.verificationUrl}`)
          context.say(
            opened
              ? 'Opened it in the browser. Waiting for approval…'
              : 'Open that link while signed in to the studio. Waiting for approval…',
          )
        },
      })
      await context.tokenFile.write(storedFrom(context.studio, grant))
      return {
        lines: [
          `+ signed in to ${context.studio} as ${grant.label} (token ${shortId(grant.tokenId)})`,
          `  stored in ${context.tokenFile.path}; refresh until ${when(grant.refreshExpiresAt)}`,
        ],
        json: { tokenId: grant.tokenId, label: grant.label, studio: context.studio },
      }
    },
  },
  {
    path: ['auth', 'status'],
    usage: '',
    summary: 'who the agent acts as, its role and token expiry',
    run: async (context) => {
      const me = await context.client().getJson('/api/v1/agents/me', decodeAccessMe)
      const stored = await context.tokenFile.read()
      return {
        lines: [
          `studio   ${context.studio}`,
          `actor    ${me.actor.kind} ${me.actor.label}`,
          `role     ${me.role}`,
          `token    ${me.token ? shortId(me.token.id) : '-'}  access until ${when(stored?.accessExpiresAt)}, refresh until ${when(stored?.refreshExpiresAt)}`,
        ],
        json: me,
      }
    },
  },
  {
    path: ['auth', 'logout'],
    usage: '',
    summary: 'revoke the agent token and delete the token file',
    run: async (context) => {
      const stored = await context.tokenFile.read()
      if (!stored) return { lines: ['Not signed in; nothing to do.'], json: { revoked: null } }
      let revoked = true
      try {
        await context.client().deleteJson(`/api/v1/agents/tokens/${stored.tokenId}`, Codec.unknown)
      } catch (error) {
        // Already revoked or expired: the studio refuses it, which is what logging out wants.
        if (!(error instanceof StudioError) || error.kind !== 'auth') throw error
        revoked = false
      }
      await context.tokenFile.remove()
      return {
        lines: [
          `- token ${shortId(stored.tokenId)} ${revoked ? 'revoked' : 'was no longer valid'}; ${context.tokenFile.path} deleted`,
        ],
        json: { revoked: stored.tokenId },
      }
    },
  },
]
