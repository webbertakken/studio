-- Which pictures and sounds of a game are in the bucket (docs/specs/011-games/games.md, The game's half). A tell asks this
-- for the few that it names, where a list of the bucket reads every one the game ever sent.
CREATE TABLE gameFile (
  gameId TEXT NOT NULL REFERENCES houseGame(id),
  name TEXT NOT NULL,
  PRIMARY KEY (gameId, name)
) WITHOUT ROWID;
--> statement-breakpoint
-- An item is kept only once its files are there, so all that items name are. Any other file is asked for anew.
INSERT INTO gameFile (gameId, name)
SELECT DISTINCT gameItem.gameId, node.atom
FROM gameItem, json_tree(CASE WHEN json_valid(gameItem.told) THEN gameItem.told ELSE 'null' END) AS node
WHERE node.type = 'text' AND (node.key = 'file' OR node.path GLOB '*.play.files');
