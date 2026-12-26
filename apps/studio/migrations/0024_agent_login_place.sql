-- Where an agent's sign-in was asked from (team.md, Agents): the town and country as Cloudflare places the request, so
-- the member who lets it in sees more than the name the asker gave itself. The IP address is not kept.
ALTER TABLE studioAgentLogins ADD COLUMN askedFrom TEXT;
