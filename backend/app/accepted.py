"""Lists the words the admin accepted in the panel that aren't in the game yet, as lines
for data/player_words.txt:

    docker compose exec backend python -m app.accepted
"""

from __future__ import annotations

from . import config
from .admin import _accepted, _choices
from .boards import with_final


def main() -> None:
    inside = _accepted()
    waiting = {w: c for w, c in _choices().items() if c != "no" and w not in inside}
    spelled = {}
    with open(config.WORDS_DIR / "unlisted.tsv", encoding="utf-8") as f:
        for line in f:
            key, word, *_ = line.split("\t")
            if key in waiting:
                spelled[key] = word
    for w, c in sorted(waiting.items()):
        print(spelled.get(w, with_final(w)), c)


if __name__ == "__main__":
    main()
