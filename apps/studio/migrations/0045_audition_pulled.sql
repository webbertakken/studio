-- When a game last took back what was settled (audition.md, The push): a sound settled before that has reached it.
ALTER TABLE auditionGame ADD COLUMN pulledAt INTEGER;
