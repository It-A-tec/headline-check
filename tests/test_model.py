import json

import pytest

from app.config import ROOT
from app.model import HeadlineModel
from ml.text import normalize, word_count

MODEL = ROOT / "ml" / "model.joblib"
METRICS = ROOT / "ml" / "metrics.json"

needs_model = pytest.mark.skipif(not MODEL.exists(), reason="run `python -m ml.train` first")


def test_normalize_cleans_quotes_spaces_and_length():
    assert normalize("  It\u2019s   \u201cbig\u201d\n news  ") == 'It\'s "big" news'
    assert normalize(None) == ""
    assert len(normalize("a" * 1000)) == 300


def test_normalize_strips_site_suffix_only_for_training_titles():
    title = "Romney makes pitch, hoping to close deal : Elections : The Rocky Mountain News"
    assert normalize(title, strip_suffix=True) == "Romney makes pitch, hoping to close deal"
    assert normalize(title) == title  # user input is left alone
    # Never strip down to almost nothing.
    assert normalize("Big News | Daily Paper", strip_suffix=True) == "Big News | Daily Paper"


def test_word_count():
    assert word_count("one two  three") == 3


@needs_model
def test_trained_model_returns_valid_verdicts():
    model = HeadlineModel.load(MODEL)
    for headline in [
        "City council approves new budget for road repairs",
        "SHOCKING: You will not believe what this celebrity did last night",
    ]:
        verdict, prob = model.predict(headline)
        assert verdict in {"fake", "real"}
        assert 0.0 <= prob <= 1.0
        assert (verdict == "fake") == (prob >= 0.5)
        assert model.predict(headline) == (verdict, prob)  # deterministic


@needs_model
def test_recorded_held_out_scores_are_sane():
    """Guards against shipping a broken retrain. Not a claim about real-world accuracy."""
    m = json.loads(METRICS.read_text())
    assert m["accuracy"] >= 0.78
    assert m["per_class"]["fake"]["recall"] >= 0.55
    assert m["headlines_total"] > 10_000
