# ריבועון: the game

A daily Hebrew word-search puzzle in the style of Squaredle. Everyone gets the same
board on the same day (Israel time).

## Rules

- **Swipe** across touching letters to form a word. Letters touch in all 8 directions
  (sideways, up/down, diagonals), and a path may turn any way it likes.
- **Each cell once** per word. A gap in the shape (on special-shape days) can't be crossed.
- **4 letters or more.** Final letters (ך ם ן ף ץ) are the same tiles as כ מ נ פ צ:
  swipe מ for ם; the game shows the proper spelling.
- **Main words** are the common words of the day. Find all of them to finish the board.
- **Bonus words** are rarer forms, construct and possessive forms (גינת, ספריו), and
  slang. They aren't needed to finish; once you find some, their count shows as +N
  beside the main count. (The server still scores them double, but the screen shows no points.)
- **Theme words (★)**, on themed days, belong to the day's topic (e.g. יום כיפור) and are
  highlighted in their own group.

## Screen

| Part | What it does |
|---|---|
| Header | Name, date, board number, the day's shape (on special shapes) and theme chip; buttons for the account, ? and light/dark (and חזרה להיום on an archive day) |
| Big counter | Main words found / total. The bar under it fills right to left, weighted by letters, so long words move it more |
| Readout | The word being swiped, then the result: main, bonus, ★ theme, already found, not a word. Tap the result to see the definition; under a word that's not in the list, a flag opens the report card: it's missing, and (optionally) what it means |
| Board | Swipe only (no tapping letters one by one). Letters that no remaining main word uses turn grey |
| Under the board | סיבוב on one side; ארכיון and 🏆 at the other end, near the thumb on a phone |
| סיבוב | Rotates the board 90° (same board, new view; helps you see words) |
| המילים | Found words, grouped by length; theme words first; bonus words in their own section. Unfound words are never revealed; it only says how many are left |
| ארכיון | Every past day with your progress; tap to play it. Future days stay hidden |
| 🏆 | The leaderboard (shown only when login is on). See below |
| Finish | Finding the last main word sends a gold wave across the board, then a card rains the board's letters as confetti: the words and bonus words found and, on today's board, the player's place and streak, and a button to the leaderboard. A player who isn't on the list gets a gold card instead: "אם הייתם מחוברים, הייתם במקום ה־N היום. לא חבל שלא תופיעו בטבלת המובילים?", with התחברות / הוספת השם שלי as the main button. When the board still hides bonus words, a dashed amber box says how many are left, that grey letters can be part of them, and offers להמשיך לחפש (it closes the card); with all of them found it says so instead. An archive board says it doesn't count for the leaderboard |
| Tutorial | A first visit starts on this page instead of the game, in four steps on a practice board with gaps holding only שלום and מוצר: swipe שלום (and see מ turn into ם at the end); find מוצר after ש and ל grey out; open the word list from the counter and tap a word for its definition; then meet the rotate, archive and ? buttons (? holds all the rules) and go into the game. A small דילוג in the header skips it. Remembered as `ribuon:seen:tutorial` (older players' `ribuon:help-seen` counts too) |
| ? | The rules, in the app's own words, and where the words come from (Hspell, wordfreq, Milog), from the header any time |
| First-time cards | One card at a time, the first time a player meets each: a hint opening, a bonus word (what bonus words are, with גינה / גינת), a ★ theme word (what theme words are and where they show in the list). Remembered as `ribuon:seen:<name>` (`hint:<id>`, `bonus`, `theme`), falling back to `sessionStorage` and memory where `localStorage` can't be written |
| Definition card | Tap any found word: a short definition (scraped from Milog by the backend), a link to the full Milog entry, and "show on board". A link under them opens the report card: the word doesn't belong in the game, and (optionally) why |

Progress is saved per day in the browser (`localStorage`, key `otiot:<date>`), so a
refresh or a later visit continues where you stopped. It is also sent to the server,
under an anonymous id the browser makes up (`ribuon:player`).

## Account (optional)

The person button in the header (shown only when the server offers a way to log in)
opens התחברות: continue with Google, or get a login link by email. The login that
makes the account moves what this browser played so far into it. Logging in to an
account that already exists doesn't: that device drops its anonymous progress and
shows the account's. From then on every device logged in to the account shares the
same progress, merged word by word (a word found anywhere stays found).
Logged in, the button shows the player's initial; it opens the account card:
days saved, the leaderboard name, התנתקות (the progress stays in the account, this device starts afresh)
and מחיקת החשבון (deletes the account and its progress, after a confirmation).
On a narrow phone viewing an archive day the button makes room for חזרה להיום and
waits on today's page.

## Leaderboard

The trophy under the board opens טבלת המובילים. Until a player first opens it, the
trophy wears an amber dot, and today's page shows a "חדש!" note just above that row
pointing down at it (once; closing it counts as seen, `ribuon:seen:leaders`). The older
login note waits until this one is gone. It has three tabs:

- **היום**: today's board, by main words found; a tie goes to whoever finished the
  board first, then to more bonus words. Equal rows share a place.
- **רצפים**: days in a row on which the player found at least one main word on that
  day's own board. A streak stays alive through yesterday until today is played.
- **השלמות**: boards completed (every main word, on the board's own day), with two
  numbers per player: סה״כ, all of them, and ברצף, the current run of completed days.
  Tapping a column's name ranks by it; it opens on סה״כ. A day that was played but not
  completed breaks this run, not the one in רצפים.

Only progress saved on the board's own day (Israel time) counts, so playing old days
from the archive can't climb a ranking or fill a streak gap. Only accounts that gave
a name are listed, top 50. Right after a login that has none, the card asks for it:
first and last name, filled in from Google's name (an email login starts empty), or
"או כינוי במקום" for a nickname. Nothing is listed until the player saves. Real names
may repeat, the way real people's do; a nickname is unique: it may not match anyone
else's name, however it's cased, spaced or punctuated (`accounts.name_key`). Names are
2–30 letters or digits. A Google account's photo shows beside the name (others get
their initial), unless the player unticks "להציג את התמונה שלי" in the card.
Everyone else still sees the place they would have, as a dashed "כאן הייתם" row put
into the list where they'd rank, and a button to log in or add their name. Clearing
the name takes the player off the list.

An award beside a name opens its card. שמונה נרות is for a whole Hanukkah solved; מילה
טובה is for a reported word the admin said thanks for, and its card lists those words:
the ones they suggested and the ones they commented on. A word that's on today's board
joins the list only tomorrow, so the card never gives an answer away.

## A shared board

Everyone in the shelter on one board, each on their own phone. The boards are small, about ten
minutes for a few players. Someone opens a room
(לוח משותף, in the welcome card and in the לוחות ממ"ד card) and gets a 5-digit code;
the others type it, with a name, or open the invitation link (`/?room=12345`). Opening one takes an
account; joining with a code doesn't, and the card recommends one: a guest who logs in
keeps their place and words, and can go on from any device.

- A word anyone finds counts for all of them, within about 2 seconds. It plays on everyone
  else's board: the letters light up one after another in the finder's colour, with a tag
  of their name and the word. Swiping goes on through it; of a pile that came at once
  (back from a screen that was off) only the last ones play.
- The strip under the header shows the code, the last word someone else found, and who is
  here. The word list has a small picture of the finder beside each word that isn't yours,
  and a word's definition card says who found it.
- Each game has its own table, מי מצא מה: the players by how many words they found (then
  by bonus words), each one's share, and, under their name, every word they found and
  their longest. From the second board on it also ranks them over all the room's boards.
  It's in the room's card (tap the strip), and behind the trophy, which in a room opens it
  instead of the daily leaderboard.
- With no reception the game goes on: words found wait on the device and are sent when
  it's back.
- Solving the board shows the same table. לוח חדש לכולם moves the whole room to
  a new board, made live for them; before the board is solved it asks first.
- ללוח היומי, in the row under the board, goes to the day's board and keeps the player's
  place in the room; ללוח המשותף, beside the strip on the day's board, comes back to it.
  For whoever isn't in a room the same button says לוח משותף, and opens the way in.
- A reload comes back to the room (or to the day's board, for whoever went there). יציאה in
  the room's card leaves it for good, once the server has every word found. Leaving keeps the words found; the code lets you back in.
- Up to 30 players. It's outside the leaderboard, the streaks and the player's own
  progress. A room closes after a week with nobody playing in it.

## How everyone did

A small globe rides the progress bar at the average progress of everyone who played
that board on its own day (by letters, like the bar). It slowly turns, ripples once
when it appears, and turns gold once the player's fill passes it. Tapping or hovering
it shows the average in words, and "אתם מעל הממוצע" when the player is ahead. It
counts every player, logged in or not, but never says how many played or finished
(the API doesn't send those counts), so a quiet day doesn't look empty; with fewer
than two players it stays hidden. It refreshes every 30
seconds while the page is open.

## Days

- Weekdays: a 4×4 board with 40–90 main words, at least one 7-letter word and several
  6-letter words.
- Saturdays: a special shape (heart, diamond, מגן דוד, ring...), rotating weekly.
- Holidays and chosen dates: a theme, and optionally a shape.

`schedule.json` decides all of this; see [BOARDS.md](BOARDS.md).
