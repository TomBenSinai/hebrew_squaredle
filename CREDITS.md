# Licenses and credits

ריבועון's code, word lists and docs are licensed under the GNU Affero General Public
License, version 3 ([LICENSE](LICENSE)), except for the data below. If you run a changed
version online, the license asks you to offer its players your source code.

| What | Where in this repo | License |
|---|---|---|
| [Hspell 1.4](http://hspell.ivrix.org.il/) by Nadav Har'El and Dan Kenigsberg: the Hebrew words and their grammar | `sources/`; built from it: `data/morph.tsv`, `data/main.txt`, `data/bonus.txt`, `data/blocked_forms.txt` | AGPL-3.0 |
| [wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer: how common each word is | the numbers in `data/main.txt` and `data/bonus.txt`, rounded and filtered | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (its data) |
| [DB-IP City Lite](https://db-ip.com): which country or district an address is in | `backend/app/places.bin`, condensed by `backend/build_geo.py` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

wordfreq's data draws on, among others, [Google Books Ngrams](http://books.google.com/ngrams),
Wikipedia, the Leeds Internet Corpus, ParaCrawl, [OpenSubtitles](http://www.opensubtitles.org/)
through OPUS, and the freely available SUBTLEX word lists by Marc Brysbaert et al.

Definitions shown in the game come live from [Milog](https://milog.co.il/) and aren't stored here.

The live game's upcoming boards are kept in a private repo, because each file holds that
day's answers. `boards/` here has the boards already played up to 27 December 2026, and
`generate_days.py` makes new ones.
