-- What a turned down sound or song was made from: its take leaves with its shortlist, and the next words are to differ.
ALTER TABLE auditionRefusal ADD COLUMN prompt TEXT;
--> statement-breakpoint
UPDATE auditionRefusal SET prompt = COALESCE(
  (SELECT prompt FROM auditionSong s
    WHERE s.gameId = auditionRefusal.gameId AND s.momentId = auditionRefusal.momentId AND s.file = auditionRefusal.file),
  (SELECT prompt FROM auditionTake t
    WHERE t.gameId = auditionRefusal.gameId AND t.momentId = auditionRefusal.momentId AND t.file = auditionRefusal.file));
