"""Headline text normalisation, shared by training and inference.

Keeping this in one place guarantees the model sees the same kind of text
when it is trained and when it is asked about a headline.
"""

import re
import unicodedata

MIN_WORDS = 3
MAX_CHARS = 300

# Trailing "| Site name" or ": Section : Site name" fragments that scraped
# page titles carry. They leak the publisher, not the headline's style.
_SUFFIX = re.compile(r"\s+[|:]\s+[^|:]{2,60}$")
_SPACES = re.compile(r"\s+")

_TRANSLATE = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u2013": "-",
    "\u2014": "-",
    "\u00a0": " ",
}


def normalize(text: str, strip_suffix: bool = False) -> str:
    """Return a tidy, single-line version of a headline."""
    if text is None:
        return ""
    text = unicodedata.normalize("NFKC", str(text))
    for src, dst in _TRANSLATE.items():
        text = text.replace(src, dst)
    text = _SPACES.sub(" ", text).strip()
    if strip_suffix:
        for _ in range(2):
            shorter = _SUFFIX.sub("", text)
            if len(shorter.split()) >= MIN_WORDS:
                text = shorter
            else:
                break
    return text[:MAX_CHARS]


def word_count(text: str) -> int:
    return len(text.split())
