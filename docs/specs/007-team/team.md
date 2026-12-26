# Team

## Members

- A member is a person invited by e-mail; the first sign-in creates the studio and makes that person the owner.
- The first sign-in is accepted only from the e-mail the studio is configured with (`STUDIO_OWNER_EMAIL`, default).
- Roles: `owner` and `member`; there is at least one owner at all times.
- Demoting or removing the last owner is refused (`409`, `last_owner`).
- The owner invites by e-mail; an invite is a link valid for 7 days, used once, revocable.
- An invite is used by its e-mail's next sign-in, through the link or not; the link only greets and signs in.
- Inviting an e-mail that already has an open invite replaces it; inviting a member is refused (`409`,
  `already_member`).
- Only a hash of an invite's token is kept; the link holds the token itself.
- Removing a member signs them out everywhere and revokes their agents; what they made stays.
- A removed member keeps their record without a role, so their work still names them.

## Agents

- A member signs an agent in from the CLI with a device code and approves it under Team → Agents.
- A waiting sign-in says the town and country it was asked from, as Cloudflare places it; its IP address is not kept.
- At most 500 sign-ins wait at once, each for ten minutes; anyone may ask for one, so there is a most.
- An agent acts for that member, with the scopes approved; the member or the owner revokes it.

## Shared machines

- A member who approves a studio worker owns it; ownership moves only by the owner's hand.
- The owner of a machine sets its sharing (`team` or `owner only`), pauses it, or removes it.
- Each machine shows what it ran and for whom (contribution per member, per kind, per day).

## Audit log

- Every change of membership, role, key, cap, app, model default, verdict and delivery is logged with who and when.
- Membership entries: `invite.created`, `invite.revoked`, `member.admitted`, `member.role_changed`, `member.removed`.
- The log is readable by every member; nothing in it holds a secret or a prompt.
