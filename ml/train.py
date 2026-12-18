"""Train the Fake/Real headline classifier.

Usage:
    python -m ml.train --data path/to/FakeNewsNet/dataset

The data directory must hold the four FakeNewsNet CSV files
(politifact_fake, politifact_real, gossipcop_fake, gossipcop_real), each with
a `title` column. Any other CSVs named <something>_fake.csv / <something>_real.csv
in that folder are picked up too, so you can add your own data.

Outputs:
    ml/model.joblib   the fitted scikit-learn pipeline (trained on all data)
    ml/metrics.json   scores from a held-out 20% split, plus dataset counts
"""

import argparse
import csv
import json
import sys
from pathlib import Path

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import FeatureUnion, Pipeline

from ml.text import MIN_WORDS, normalize, word_count

HERE = Path(__file__).resolve().parent
MODEL_PATH = HERE / "model.joblib"
METRICS_PATH = HERE / "metrics.json"
LABELS = ["real", "fake"]  # index 0 = real, index 1 = fake
RANDOM_STATE = 42


def load_rows(data_dir: Path):
    """Read every *_fake.csv / *_real.csv and return cleaned (text, label) pairs."""
    csv.field_size_limit(10**8)
    texts, labels, sources = [], [], []
    files = sorted(data_dir.glob("*_fake.csv")) + sorted(data_dir.glob("*_real.csv"))
    if not files:
        sys.exit(f"No *_fake.csv / *_real.csv files found in {data_dir}")
    for path in files:
        label = 1 if path.stem.endswith("_fake") else 0
        with path.open(encoding="utf-8", errors="replace", newline="") as fh:
            for row in csv.DictReader(fh):
                title = normalize(row.get("title", ""), strip_suffix=True)
                if word_count(title) < MIN_WORDS:
                    continue
                texts.append(title)
                labels.append(label)
                sources.append(path.stem.rsplit("_", 1)[0])
    return texts, labels, sources


def dedupe(texts, labels, sources):
    """Drop repeated headlines, and drop any headline that carries both labels."""
    seen = {}
    for t, y, s in zip(texts, labels, sources):
        seen.setdefault(t.lower(), []).append((t, y, s))
    out_t, out_y, out_s = [], [], []
    conflicts = 0
    for group in seen.values():
        if len({y for _, y, _ in group}) > 1:
            conflicts += 1
            continue
        t, y, s = group[0]
        out_t.append(t)
        out_y.append(y)
        out_s.append(s)
    return out_t, out_y, out_s, conflicts


def build_pipeline() -> Pipeline:
    features = FeatureUnion(
        [
            (
                "words",
                TfidfVectorizer(
                    lowercase=True,
                    ngram_range=(1, 2),
                    min_df=2,
                    sublinear_tf=True,
                    strip_accents="unicode",
                ),
            ),
            (
                "chars",
                TfidfVectorizer(
                    lowercase=False,  # keep CAPS and punctuation style
                    analyzer="char_wb",
                    ngram_range=(2, 5),
                    min_df=3,
                    sublinear_tf=True,
                    max_features=200_000,
                ),
            ),
        ]
    )
    clf = LogisticRegression(
        C=4.0,
        class_weight="balanced",
        max_iter=2000,
        solver="liblinear",
        random_state=RANDOM_STATE,
    )
    return Pipeline([("features", features), ("clf", clf)])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", required=True, type=Path, help="folder with the labeled CSV files")
    args = parser.parse_args()

    texts, labels, sources = load_rows(args.data)
    n_loaded = len(texts)
    texts, labels, sources, conflicts = dedupe(texts, labels, sources)
    y = np.array(labels)
    print(f"Loaded {n_loaded} headlines, kept {len(texts)} after cleaning "
          f"({conflicts} conflicting duplicates dropped).")
    print(f"Real: {int((y == 0).sum())}  Fake: {int((y == 1).sum())}")

    x_train, x_test, y_train, y_test, _, src_test = train_test_split(
        texts, y, sources, test_size=0.2, stratify=y, random_state=RANDOM_STATE
    )

    model = build_pipeline()
    model.fit(x_train, y_train)
    pred = model.predict(x_test)

    acc = accuracy_score(y_test, pred)
    macro_f1 = f1_score(y_test, pred, average="macro")
    print(f"\nHeld-out accuracy: {acc:.3f}   macro F1: {macro_f1:.3f}\n")
    print(classification_report(y_test, pred, target_names=LABELS, digits=3))

    per_source = {}
    src_arr = np.array(src_test)
    for name in sorted(set(sources)):
        mask = src_arr == name
        per_source[name] = round(float(accuracy_score(y_test[mask], pred[mask])), 4)
        print(f"  accuracy on held-out {name}: {per_source[name]:.3f} ({int(mask.sum())} headlines)")

    report = classification_report(y_test, pred, target_names=LABELS, output_dict=True, digits=4)
    METRICS_PATH.write_text(
        json.dumps(
            {
                "dataset": "FakeNewsNet headlines (politifact + gossipcop)",
                "headlines_total": len(texts),
                "headlines_real": int((y == 0).sum()),
                "headlines_fake": int((y == 1).sum()),
                "held_out_fraction": 0.2,
                "accuracy": round(float(acc), 4),
                "macro_f1": round(float(macro_f1), 4),
                "per_class": {k: {m: round(v, 4) for m, v in report[k].items()} for k in LABELS},
                "accuracy_by_source": per_source,
            },
            indent=2,
        )
        + "\n"
    )

    # Final model: refit on everything so no labeled headline goes to waste.
    final = build_pipeline()
    final.fit(texts, y)
    joblib.dump({"pipeline": final, "labels": LABELS}, MODEL_PATH, compress=3)
    print(f"\nSaved {MODEL_PATH.name} ({MODEL_PATH.stat().st_size / 1e6:.1f} MB) and {METRICS_PATH.name}")


if __name__ == "__main__":
    main()
