#!/bin/sh
# Copies real minis game art (made with the incumbent studio) into public/art as 640 px WebP.
set -eu
source_root="${MINIGAMES_ROOT:-$HOME/Repositories/minigames}/apps/web/public/games"
target="$(dirname "$0")/../public/art"
mkdir -p "$target"
for game in abalone bonaken brix capitalism cardGames checkers chess dinoTd doodleGames findTheDifferences fruitSweeper gameOfElements glimpse hexagon klaverjassen letterSwap poker quickFireQuiz tenThousand trivia yacht dudo diceGames wordGames; do
  source="$source_root/$game/image.webp"
  [ -f "$source" ] || source="$source_root/$game/thumbnail.webp"
  [ -f "$source" ] || { echo "skip $game (no art)"; continue; }
  ffmpeg -loglevel error -y -i "$source" -vf "scale=640:-2" "$target/$game.webp"
done
ls "$target" | wc -l
