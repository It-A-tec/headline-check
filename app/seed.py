"""Optional demo data: one demo account with a few checks in its history.

    python -m app.seed                 # prints the generated demo password once
    DEMO_PASSWORD='...' python -m app.seed

Never run this on a public deployment unless you want a public demo account.
"""

import os
import secrets
import sys

from app import model as model_service
from app.config import Settings
from app.db import connect, init_db, utcnow
from app.security import hash_password

DEMO_EMAIL = "demo@headlinecheck.example"

SAMPLE_HEADLINES = [
    "City council approves new budget for road repairs after public hearing",
    "SHOCKING: Celebrity secretly married in midnight ceremony, sources reveal",
    "Researchers publish study on sleep and memory in teenagers",
    "You won't believe what this famous actor was caught doing last night",
    "Local school receives grant to expand its science programme",
    "BREAKING: Government hiding miracle cure that doctors don't want you to know",
]


def main() -> None:
    settings = Settings.from_env()
    init_db(settings.database_path)
    model = model_service.try_load(settings.model_path)
    if model is None:
        sys.exit("Train the model first: python -m ml.train --data <dataset folder>")

    password = os.getenv("DEMO_PASSWORD") or secrets.token_urlsafe(12)
    conn = connect(settings.database_path)
    try:
        row = conn.execute("SELECT id FROM users WHERE email = ?", (DEMO_EMAIL,)).fetchone()
        if row:
            sys.exit(f"{DEMO_EMAIL} already exists; nothing to do.")
        cur = conn.execute(
            "INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)",
            (DEMO_EMAIL, hash_password(password), utcnow()),
        )
        user_id = cur.lastrowid
        for headline in SAMPLE_HEADLINES:
            verdict, fake_prob = model.predict(headline)
            conn.execute(
                "INSERT INTO checks (user_id, headline, verdict, fake_prob, created_at) VALUES (?, ?, ?, ?, ?)",
                (user_id, headline, verdict, fake_prob, utcnow()),
            )
        conn.commit()
    finally:
        conn.close()
    print(f"Created {DEMO_EMAIL} with {len(SAMPLE_HEADLINES)} sample checks.")
    if not os.getenv("DEMO_PASSWORD"):
        print(f"Password (shown once): {password}")


if __name__ == "__main__":
    main()
