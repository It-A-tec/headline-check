"""Loads the trained classifier and turns a headline into a Fake/Real verdict."""

import logging
from pathlib import Path

import joblib

from ml.text import normalize

log = logging.getLogger("headline-check")

FAKE_THRESHOLD = 0.5


class HeadlineModel:
    def __init__(self, pipeline, labels):
        self._pipeline = pipeline
        self._labels = labels
        self._fake_index = list(pipeline.classes_).index(1)

    @classmethod
    def load(cls, path: Path) -> "HeadlineModel":
        bundle = joblib.load(path)
        return cls(bundle["pipeline"], bundle["labels"])

    def predict(self, headline: str) -> tuple[str, float]:
        """Return ("fake" | "real", fake_probability)."""
        text = normalize(headline)
        fake_prob = float(self._pipeline.predict_proba([text])[0][self._fake_index])
        return ("fake" if fake_prob >= FAKE_THRESHOLD else "real"), fake_prob


def try_load(path: Path) -> HeadlineModel | None:
    if not path.exists():
        log.error("Model file %s not found. Run: python -m ml.train --data <dataset folder>", path)
        return None
    return HeadlineModel.load(path)
