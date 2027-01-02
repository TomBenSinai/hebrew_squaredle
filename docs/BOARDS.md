# Creating boards: a how-to

All commands run from the project folder with Python 3.10+. Nothing needs the internet.

## Every day, by the schedule

```bash
python generate_days.py --days 60                      # the next 60 days (skips days already made)
python generate_days.py --start 2026-10-01 --days 30 --force   # remake a range
```

The app serves `daily/` straight from disk, so a new day is live as soon as it is
written. Keep the boards under version control: they're the record of what every day was.

## The live boards are private

`boards/` in this repo holds only old boards, for development and the tests. The live
game's are in the private repo `ribuon-boards` (`daily/`, `mini/`, `salt.txt`), because
each file holds that day's answers. Point the generator at a clone of it, and every
command here works on that folder instead:

```bash
export RIBUON_BOARDS_DIR=/path/to/ribuon-boards
```

`salt.txt` is a secret that goes into every board's seed. Without it anyone could make
tomorrow's board from this code, so the generator refuses to write into
`RIBUON_BOARDS_DIR` when it's missing. Never copy it, or an unplayed board, into this repo.

## Look at a day

```bash
python generate_days.py --show 2026-09-19
```

## Make one day special

```bash
python generate_days.py --date 2026-10-03 --shape heart
python generate_days.py --date 2026-10-03 --shape "XXXXX/X...X/XXXXX"      # inline shape
python generate_days.py --date 2026-10-03 --min-long-words 8               # any setting
```

`--date` always overwrites that day and records the change in `schedule.json`, so later
bulk runs keep it. `--no-save` just prints the board (nothing is written).

## The schedule (`schedule.json`)

```json
{
  "default":  {"shape": "4x4"},
  "weekdays": {"saturday": {"shape": ["heart", "diamond", "star"]}},
  "dates":    {"2026-09-26": {"theme": "sukkot"},
               "2026-10-01": {"shape": "heart", "min_long_words": 8}}
}
```

Most specific wins: date > weekday > default. A list of shapes rotates week by week.

## Shapes (`shapes.json`)

```json
"heart": {"title": "לב", "mask": [".X.X.", "XXXXX", "XXXXX", ".XXX.", "..X.."]}
```

`X` = cell, `.` = gap. `python generate_days.py --shapes` draws them all. Irregular
shapes calibrate their own word range. A shape can add its own `"settings"`
(e.g. `"star": {..., "settings": {"max_main": 100}}` keeps the big shapes from
getting crowded); the schedule and themes still override them.

## A new theme (`themes/<name>.json`)

```json
{
  "title": "יום כיפור",
  "shape": "4x4",
  "required": ["כיפור", "כפרה", "שופר", "וידוי", "נדרים", "קדושה", "יונה"],
  "words": ["סליחה", "תשובה", "תפילה", "..."],
  "min_words": 7,
  "settings": {"main_zipf": 4.0, "min_longest": 6, "min_long_words": 3}
}
```

- `required`: always placed on the board (packed so they share letters).
- `words`: count as main words and get a ★ if they happen to appear.
- `min_words`: at least this many theme words on the board.
- `settings`: any generation setting for this theme's days.
- `shape`: default shape for the theme (a date entry can override).
- `skin` (optional): a look for the theme's days, e.g. `{"name": "hanukkah", "day": 3, "gift": true}`
  (blue and gold, a hanukkiah with 3 candles beside the name, and a dreidel for the
  spin button). `"gift": true` adds דמי חנוכה: one free main word per player, from
  the top of the word list: a random one, or, once the reveal hint shows the missing
  words, the one they pick (big board only). It is read from
  the theme file when the board is served, not stored on the board, so it can be
  added to days already made without regenerating them. Skins live in
  `frontend/src/styles/skins.css`; that day's ריבועוני wears the same one.

Then: `python generate_days.py --date 2026-09-19 --theme yomkippur`.

### Recipe for a good theme

1. **Collect** 15–30 topic words of 4+ letters; check they exist in the lists:
   ```bash
   python -c "from wordgame import *; L=Lexicon.load('data'); [print(w, L.lookup(w)) for w in 'שופר כיפור'.split()]"
   ```
   (`main`/`bonus` = fine, `blocked` = can't be used, `None` = unknown, still allowed as a theme word).
2. **How many fit?** A 4×4 holds about 5–8 required words, a 5×5 about 8–10, a 6×6 about 15.
   Test a set before committing:
   ```bash
   python -c "import random; from wordgame import *; from wordgame import _place_words; \
   print(_place_words('כיפור כפרה שופר וידוי'.split(), Shape.square(4), random.Random(1)))"
   ```
   `None` = doesn't fit; drop the longest word or one with rare letters, or use a
   bigger shape. Words sharing letters (כיפור/כפרה, סליחה/סליחות) pack best.
3. **Put the rest in `words`**, not `required`.
4. **Generate and check** the main count. If it's far above the usual range (packed
   boards are crowded), add `"main_zipf"` (4.0 for a 4×4 with 7 words, 4.5 for a
   6×6 with 15). If generation fails, set `"max_longest": 0` and
   `"max_long_words": 0` to drop the day's exact-length rules (a packed board has
   little room left to hit an exact longest word), lower `min_long_words` /
   `min_longest`, or raise `max_same_letter` in the theme `settings`.

## The shelter boards (`themes/mamad.json`)

Seven boards that belong to no day: open to everyone, never ranked. The theme's
`boards` holds each board's shape, required words and own settings (over the shared
`settings`), and `avoid` the word starts that get a board made again (casualties). A board
with more than 1.7 bonus words per main word is made again too. They live in this repo, `boards/mamad/`.

```bash
python generate_days.py --pack mamad           # only the missing ones
python generate_days.py --pack mamad --force   # all again: resets what players found on them
```

`RIBUON_MAMAD=0` in the server's `.env` (then `up -d`) takes them, and the strip that
opens them, off the site. Don't delete the files: saved progress is checked against them.

## The shared boards (`themes/together.json`)

The boards for playing together in a room (see [GAME.md](GAME.md#a-shared-board)) are made
live, by the rules in this theme: a shape picked at random from `boards` with its settings,
no required words, `avoid` and the 1.7 bonus cap as above, and never with loosened rules.
`backend/app/make_boards.py` does it in a low-priority process of its own. It keeps 24
ready in the database, so a room gets its board at once, and makes more when 16 are left.
A board goes to one room only, and is deleted with it.

They're small, 12-17 letters and 20-32 main words, for about ten minutes with a few players.
A change to the theme reaches only boards made after it, so clear the ready ones too (not
those already in a room) and restart, which makes new ones:

```bash
docker compose exec backend python -c "from app.deps import rooms
with rooms()._tx() as db: db.execute('DELETE FROM live_boards WHERE code IS NULL')"
```

The stored ones are for when none is ready: a burst of rooms, a room that skips more than
40 boards in an hour, or a failed run (it's in the API's log). Nobody has played them, so
they live in the private `ribuon-boards`, in `together/`, made with its salt (the theme's
`"private": true`). Without them, as on a fresh clone of this repo, a room only ever gets
a live board, and with none ready the player is asked to try again in a moment.

```bash
export RIBUON_BOARDS_DIR=/path/to/ribuon-boards
python generate_days.py --pack together        # only the missing ones; commit them there
```

Of these a room gets one that neither it nor anyone in it has played. Add boards at the end of
the theme's `boards`; don't remake or delete one, since open rooms hold finds on it. To
replace them all, raise the theme's `first` past the last one and run the command: the old
ones stay for the rooms on them, and are no longer given out (1-30, which were bigger).
`RIBUON_ROOMS=0` in the server's `.env` (then `up -d`) takes shared boards off the site;
`RIBUON_LIVE_BOARDS=0` keeps them, on the stored boards only. Rooms nobody came to for a
week are deleted every hour, switched off or not.

## Word lengths vary by day

A board's longest word and how many long words it holds are picked per day, from
the seed, so days don't all feel the same:

- `min_longest`..`max_longest` — the day's longest main word is *exactly* a length
  drawn from this range (no *main* word is longer; bonus words are not capped). A
  4×4 draws 6, 7 or 8; bigger shapes reach further.
- `min_long_words`..`max_long_words` — the day's target number of `long_len`+ letter
  words; the board lands within ±1 of it. On a day whose longest word is shorter
  than `long_len`, that day's own length counts as "long" instead.

Set a `max_` below its `min_` (or to 0) to go back to a plain floor with no ceiling
and no day-to-day variation. Setting only the `min_` in a theme or a `schedule.json`
entry does the same on its own: "at least 6" means a floor, so the shape's own
ceiling is dropped rather than turning it into "exactly 6..8". Ask for a range by
setting both. If a board can't be made, the first thing `relax` gives up is the
ceilings — a *lower* ceiling is a stricter rule, not a looser one.

## Settings reference

`python generate_days.py --help` and `--presets`. Every setting is also a flag:
`--min-main --max-main --spread --min-longest --max-longest --long-len
--min-long-words --max-long-words
--all-cells-used --max-same-letter --min-distinct --main-zipf --max-steps
--max-attempts --relax`.

## Fixing words

- A word shouldn't count: add it to `data/exclude.txt` (names) or
  `data/blocklist.txt` / `data/blocked_lemmas.txt` (offensive).
- A missing word: `data/extra_spellings.txt` or `data/function_words.txt`; slang in
  `data/slang.txt`.
- Then `python build_wordlists.py` (needs `wordfreq`, online) and regenerate **future**
  days only.
