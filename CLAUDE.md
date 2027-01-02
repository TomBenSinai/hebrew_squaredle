# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

ריבועון: a daily Hebrew Squaredle-style word grid. Python 3.10+, **standard library only**. Everything runs offline except `build_wordlists.py` (needs `pip install wordfreq`) and `analyze_hspell.py` (needs a compiled Hspell 1.4 with `--enable-linginfo`).

Further docs: `README.md`, `docs/BOARDS.md` (how-to for boards/shapes/themes — read before changing boards), `docs/ALGORITHM.md`, `docs/GAME.md`, `skills/ribuon-boards/SKILL.md`.

## Commands

```bash
python -m unittest test_wordgame -v                          # all tests (~2 min: they generate boards)
python -m unittest test_wordgame.TestThemes -v               # one class
python -m unittest test_wordgame.TestBasics.test_neighbors   # one test

python generate_days.py --days 60                  # fill upcoming days by schedule.json (skips existing files)
python generate_days.py --start YYYY-MM-DD --days N --force   # regenerate a range
python generate_days.py --date YYYY-MM-DD --shape heart       # one special day (written into schedule.json; --no-save to just try)
python generate_days.py --date YYYY-MM-DD --theme sukkot      # themed day
python generate_days.py --show YYYY-MM-DD | --shapes | --presets
python generate_days.py --mini --days 60         # ריבועוני: plain 3x3 boards into boards/mini/ (no schedule/themes)
python generate_days.py --pack mamad                # the shelter boards, boards/mamad/ (docs/BOARDS.md); on no day, not ranked
python generate_days.py --pack together             # the stored boards rooms fall back on; private: set RIBUON_BOARDS_DIR, commit them there
python build_wordlists.py                          # rebuild data/main.txt, bonus.txt, blocked_forms.txt, unlisted.tsv (online)
python add_words.py [--write]                      # put data/player_words.txt on upcoming boards already made
docker compose exec backend python -m app.accepted # words accepted in the admin panel, as lines for player_words.txt
```

React app + API:

```bash
docker compose up --build                          # frontend http://localhost:5174, API 127.0.0.1:8001
cd frontend && npx tsc -b                          # typecheck
docker compose exec -w /repo backend python -m unittest test_wordgame   # tests on Python 3.12
docker compose exec backend python -m unittest discover -s tests -v     # backend (login) tests, seconds
```

## Architecture

- **`wordgame.py`** is the whole engine; the other scripts are thin CLIs over it.
  - `normalize()` strips niqqud and folds final letters (ך ם ן ף ץ → כ מ נ פ צ). All matching, trie keys and board letters use normalized forms; the proper spelling is returned to the player.
  - `Shape` is a mask of rows (`X` = cell, `.` = hole). Cells are numbered in reading order **skipping holes**; `neighbors(shape)` gives 8-way adjacency and holes block paths. Paths everywhere are lists of these cell indices.
  - `Lexicon.load("data")` builds one trie over `main.txt`, `bonus.txt`, `blocklist.txt`, `blocked_forms.txt` with precedence BLOCKED > MAIN > BONUS. `lex.common_only(zipf)` and `lex.with_main(words)` derive variants (used for `main_zipf` and theme words).
  - `Settings` holds the generation constraints. Squares use `PRESETS` via `preset(n)`; other shapes use `settings_for(shape, lex)`, which **calibrates** ranges by solving random boards of that shape. Any field can be overridden.
  - `generate()` = simulated annealing (`_anneal`, cost via `_evaluate`) toward a MAIN-word count target plus rules (longest word, long-word count, letter variety, every cell used, no blocked word). Theme `required` words are placed first (`_place_words`) and frozen. If `relax` is on, failed rounds loosen rules and record them in `board.relaxed`.
  - `seed_for()`/`daily_board()`: seed = sha256 of salt + layout + date, so boards are deterministic **given the word lists and settings**. The 5x5 key format is kept for backward compatibility — don't change seed keys.
  - `Board` (JSON round-trip via `to_json`/`from_json`, `save_board`) and `Game` (`submit_path`/`submit_word`, scoring via `word_points`, bonus words worth double).
- **`generate_days.py`**: `plan_for()` merges `schedule.json` layers (default < weekday < date). Shape precedence: date's own shape > theme's `shape` > weekday/default; a list of shapes rotates by ISO week. A theme's `settings` apply unless the date entry sets the same key. Generation runs in a process pool (`_init` loads the Lexicon per worker).
- **`backend/`** (FastAPI, its own deps in `backend/requirements.txt`): imports `wordgame.py` and serves `boards/daily` (`RIBUON_BOARDS`, `RIBUON_MINI_BOARDS`; in production, the private boards clone). Future days return 404. The board endpoint never sends word lists: swipes are checked server-side (`POST /boards/{date}/check` takes cell indexes on the *unrotated* board). Progress is saved in SQLite, keyed by `deps.current_player`: `user:<id>` with a session cookie, else `X-Player-Id` (an anonymous id from the browser); a dead session cookie gets 401 `session_ended`, never the anonymous fallback. Optional login lives in `auth.py` (routes), `accounts.py` (users, hashed sessions and email tokens), `google.py` (OIDC + PKCE) and `mailer.py` (SMTP); `/api/auth/claim` moves anonymous progress into the account, once, only for the session whose login made the account (`sessions.made_user`, cleared by the claim). Every write must be `Content-Type: application/json` (CSRF guard in `main.py`). `leaderboard.py` ranks a day and streaks from `on_day` (progress saved on the board's own day, written by `PUT /progress`; archive play never counts), listing only accounts with a `nickname` (`PUT /api/auth/nickname`: a real name, `name_real`, may repeat; a nickname is unique by `accounts.name_key`) and their Google `picture` unless `show_picture` is off (`PUT /api/auth/picture`); `/leaderboard/{date}/stats` gives everyone's averages for the progress bar, with no names. `/define/{word}` scrapes Milog (it has no CORS). A theme's `skin` (`themes/*.json`, read when the board is served, so it reaches days already made) gives the day a look (`frontend/src/styles/skins.css`); with `"gift": true`, `POST /boards/{date}/gift` hands each player one free main word per board (Hanukkah's דמי חנוכה, the `gifts` table): a reveal slot they pick or a random one, the same word if asked again. `achievements.py` gives the שמונה נרות badge (every board of one Hanukkah solved, archive play included) and the מילה טובה one (the admin thanked them for a reported word, `POST /api/admin/thank`; they get a card once, `user.thanks` in `/auth/me`; its card on the leaderboard lists the words, `helped`, except ones on today's board), shown on the leaderboard as `badges` and explained by `features/Award.tsx`. `admin.py` serves the owner's panel at `/admin` (`frontend/src/admin/`, its own lazy chunk) to the one account whose verified email is `config.ADMIN_EMAIL` (`RIBUON_ADMIN_EMAIL`), 404 to anyone else; it counts saved progress plus three tables kept for it as bare counts with no player, as `privacy.html` promises: `misses` (wrong guesses, sent in batches by `state/misses.ts`), `reports` (words players reported as missing, from the "not in the list" message, or odd, from the definition card: `POST /boards/{date}/reports`; `state/reports.ts` remembers on the device what was sent, so each word goes once; an optional explanation goes to `report_notes`, also with no player; a logged-in reporter who leaves the "thank me" box checked is kept apart, in `reporters`) and `places` (country or Israeli district, looked up offline in `places.bin` by `geo.py`; refresh with `backend/build_geo.py`). Its "מועמדות להוספה" lists real words the game lacks (`data/unlisted.tsv`) that at least 10 players and a quarter of those who had them tried (`_candidates`), to go through as a deck of cards (`admin/Swipe.tsx`); the admin's answers go to `word_choices` and change nothing by themselves: `app.accepted` → `player_words.txt` → `build_wordlists.py` → `add_words.py` puts them in the game. It covers today's words until the admin solved the board. `python -m app.broadcast` emails news to every account (dry run unless `--really`; each address once per campaign, `news_optout` skipped). **ריבועוני** (the 3x3 board, logged-in only) shares every board/progress route under the id `mini-YYYY-MM-DD` (`boards.is_mini`, `boards/mini/`): `deps.day` answers 401 `login_required` without a session (`session_ended` with a dead one), only today's is offered (no archive) but past ones still take late saves, `/api/days` names it as `mini`. Its `on_day` rows are filed under its id, so it has its own day ranking and streaks (`leaderboard.streak_board(mini=True)`), never mixed with the big board's. **Shared boards** (`rooms.py` routes, `room_repo.py` tables; off with `RIBUON_ROOMS=0`): a 5-digit code puts up to 30 players, login or not, on one board, made live (`make_boards.py`: a separate process keeps a stock in the `live_boards` table, by the rules of `themes/together.json`; ids `together-x…`; `RIBUON_LIVE_BOARDS=0` turns it off) or, with none ready, from the private repo's `together/` (`RIBUON_TOGETHER_BOARDS`; the tests make their own from old days); opening a room takes an account (401 `login_required`), and joining again after a login moves the guest's seat (their `X-Player-Id`) to the account. The client (`state/useRoom.ts`) polls every 2.5 s (1.5 s while others are online) with the last `rev` it saw and gets the whole room only when it changed (403 `left`: they left on another device; the seat goes); its own finds wait in localStorage until the server took them. Room finds never reach `progress`, the leaderboard or the admin's counts of the daily game; the admin panel's משותף tab (`GET /api/admin/rooms`) counts the rooms themselves, and a room deleted after its week leaves a row of bare numbers in `room_log`, with no code or player. `useGame` takes the room's board and store through `shared`; `hooks/useTheirFinds.ts` queues the others' new finds for `Board` to play.
- **`frontend/`** (Vite + React + TS): base components in `src/components/` (Button, Pill, Chip, Modal, ProgressBar, Tile), screens in `src/features/`, game state in `src/state/useGame.ts`, progress in `src/state/progressStore.ts` (localStorage first, synced to the API), login in `src/state/auth.ts` (`bootAuth` finishes a login and, for a new account, claims before the first sync; logging in to an existing account drops the device's local progress instead; logout wipes the device; a login change bumps `ribuon:epoch` so other open tabs reload) and `features/AccountModal.tsx`. `lib/layout.ts` maps rotated cells back to the stored ones (`layout.base`).
- **Word data pipeline**: `sources/` (Hspell lists, AGPL) → `analyze_hspell.py` → `data/morph.tsv` → `build_wordlists.py` (+ hand lists `slang.txt`, `extra_spellings.txt`, `function_words.txt`, `player_words.txt` (reported by players and accepted: each line names its list), `exclude.txt`, `blocklist.txt`, `blocked_lemmas.txt`) → `data/main.txt`, `data/bonus.txt` (`word<TAB>zipf`), `data/blocked_forms.txt`, and `data/unlisted.tsv` (real words on neither list, minus the names and misspellings of `not_words.txt`). Blocking works on Hspell lemmas, so every inflection of a blocked lemma is blocked.

## Ground rules

- **This repo is public; the live boards aren't in it.** They are in the private repo
  `ribuon-boards` (`daily/`, `mini/`, `together/`, and `salt.txt`, the secret in every seed). Set
  `RIBUON_BOARDS_DIR` to a clone of it before running `generate_days.py` for the live game,
  and never commit an unplayed board or the salt here. `boards/` has old boards, for
  development and the tests.
- Stored boards are the record of played days. **Never regenerate today or past days** unless explicitly asked (it resets players' saved progress). Word-list or setting changes should only be applied to future days (`--start <tomorrow> --force`).
- **Never ship a board flooded with bonus words**: a daily board has at most 1.7 bonus
  words per main word, themed and special days included (ריבועוני: at most 30 bonus words).
  `main_zipf` switches `max_bonus_ratio` off and turns every less common word into bonus
  (Hanukkah 2026 got 440-660 bonus words a day), so don't use it on a daily board without a
  `max_bonus` no higher than 1.7 × `min_main`; this overrides the `main_zipf` tip in `docs/BOARDS.md`.
  If a theme is too crowded, change or drop `required` words instead. `relax` can loosen
  both caps, so check the main/bonus counts of every generated board before keeping it.
- After any board change: run the tests.
- `test_wordgame.py` generates real boards, so the full run takes minutes. Only run
  it when the change can reach board generation — `wordgame.py`, `generate_days.py`,
  `schedule.json`, `shapes.json`, `themes/`, `data/` or the test file itself.
  **Don't** run it for `frontend/`, `backend/` or docs; use `cd frontend && npx tsc -b`
  for the frontend instead. When only one area moved, run that class (`TestThemes`,
  `TestShapes`, `TestSchedule`, `TestGame`, …) and save the full suite for the end.
- Don't add third-party dependencies to the game side (`wordgame.py`, `generate_days.py`, tests).
