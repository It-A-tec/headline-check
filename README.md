<<<<<<< HEAD
# Headline check

Paste a news headline, get a plain answer: **Fake** or **Real**. No score, no scale. Every answer says how it was reached: a published fact-check, a live web check, or (as a labelled last resort) only the way the headline is written.

Built for Doomsnight 2026, Earth 616, problem 03 (AI-based fake news detector). A fixed WebGL planet fills the background; the page scrolls over it.

**Live site:** `https://YOUR-SITE.onrender.com` (replace after you deploy, see [Put it online](#put-it-online))

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/YOUR-USER/headline-check)

(Replace `YOUR-USER` in the button link with your GitHub username once the repo is public.)

## For judges: start here

1. Open the live site. Click any **Try an example** button (for example *Pope endorses Trump*) to see an answer in one click.
2. To keep a history, click **Continue as guest** under the checker. No email, no password. Open **History** in the top bar to see, delete or clear your checks.
3. Or type any headline of your own.

Each guest gets a private history, so judges never see each other's checks. Guest accounts and their history are deleted after 30 days. Normal sign-up with any email also works (no email verification).

Please read the answer's label. **Fact-checked** and **Checked on the web** are backed by a linked source. **Based on writing style only** is a guess from the wording model, and the page says so.

## How it decides

Three layers, in order. The first one that reaches a verdict wins.

1. **Published fact-checks** (Google Fact Check Tools API, free key). The headline is searched against fact-checks from outlets such as PolitiFact and Snopes. If a closely matching claim has a clear rating (False, Pants on Fire, True...), that rating decides and the answer links to the fact-check. Mixed ratings (Half true, Needs context) and disagreements between checkers are ignored rather than guessed.
2. **Live web check** (Claude with web search, paid key). If no fact-check matched, Claude searches the web and answers Real or Fake only when it finds credible evidence, with a link to a page the search actually returned. If it finds nothing conclusive it says so and the app moves on.
3. **Writing-style model** (local, always available). Last resort. The answer is labelled **Based on writing style only**.

With no keys set, only layer 3 runs.

### Turn verification on

1. **Fact Check key (free):** console.cloud.google.com > new project > APIs & Services > enable **Fact Check Tools API** > Credentials > Create API key. Under *API restrictions* limit the key to the Fact Check Tools API.
2. **Claude key (paid, optional):** console.anthropic.com > API keys. Web search is billed at $10 per 1,000 searches (up to 3 per check) plus normal token cost, so a few cents a check. Set a **monthly spend limit** in the console too.
3. Put them in `.env` locally (see `.env.example`), or in the host's environment settings online, as `FACTCHECK_API_KEY` and `ANTHROPIC_API_KEY`. The keys never reach the browser or the logs, and `.env` is git-ignored.
4. Spending guards for the paid layer: `LLM_RATE_PER_MIN` (per visitor, default 6) and `LLM_DAILY_LIMIT` (everyone, per day, default 100). Answers are cached for 24 hours. When a guard trips, the app quietly falls back to the labelled style-only guess.
5. **Test your setup in 10 seconds:**
   ```bash
   python -m app.verify "Pope Francis endorses Donald Trump for president"
   ```
   It prints what each layer returned, or exactly why it failed (bad key, quota, blocked network), then what the app will answer.

## Put it online

The site needs a host that runs Python and keeps the process up. GitHub Pages cannot do this, because it only serves static files. These steps use GitHub for the code and Render (free) to run it.

### 1. Publish the code on GitHub

From inside the `headline-check` folder (the one that contains `app`, `frontend` and `requirements.txt`):

```bash
git init
git add .
git status          # check: no .env file and no web-src/node_modules in the list
git commit -m "Headline check"
git branch -M main
git remote add origin https://github.com/YOUR-USER/headline-check.git
git push -u origin main
```

Create the empty repo on github.com first (set it to **Public**, and do not tick "add a README"). Never commit API keys: `.env` is already in `.gitignore`.

### 2. Deploy on Render

1. render.com > **New > Blueprint** > connect your GitHub repo > **Apply**. `render.yaml` creates the web service and generates a `SECRET_KEY` for you.
2. When asked, paste `FACTCHECK_API_KEY` and (optionally) `ANTHROPIC_API_KEY`. You can also add them later under the service's **Environment** tab.
3. Wait for the first build (roughly 5 to 10 minutes). Your URL looks like `https://headline-check-xxxx.onrender.com`.
4. Open `YOUR-URL/api/health`. You should see `"model_loaded": true` and `"verification": {"fact_check": true, "web": true}` (each `true` only if you set that key).
5. Put the URL in the README above and in the GitHub repo's **About > Website** field.

### 3. Keep it awake for judges

Render's free tier puts a service to sleep after about 15 minutes without visitors, and the next visit then takes around a minute to load. A judge may think the site is broken. Fix it for free:

1. Make a free account at uptimerobot.com.
2. Add a monitor: type **HTTP(s)**, URL `YOUR-URL/api/health`, interval **5 minutes**.

On the free tier the server's disk is also wiped whenever it restarts or you redeploy, so accounts and histories reset then. The guest button still works every time. To keep data, use a paid plan and uncomment the disk block in `render.yaml`.

### 4. Check it before you leave

In a private/incognito window, on both a laptop and a phone:

- The home page loads with the planet behind it.
- A **Try an example** button gives an answer, and the label under it makes sense.
- **Continue as guest** works, a check is saved, and **History** shows it.
- `YOUR-URL/api/health` shows the layers you expect.
- Run `python -m app.verify "<a headline>"` once on your machine with your keys, to confirm they work.

## Run it locally

```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                   # Windows: copy .env.example .env
python -m uvicorn app.main:app --port 8000
```

Open http://localhost:8000. Python 3.12 or 3.13 is recommended (the project pins scikit-learn 1.9.1 to match the saved model). The trained model (`ml/model.joblib`) is included. You do not need Node: the planet bundle is already built.

If `SECRET_KEY` is empty a temporary one is used and everyone is logged out on each restart.

Optional demo data: `python -m app.seed` creates `demo@headlinecheck.example` with sample history and prints its password once. Do not run it on a public deployment.

## Test it

```bash
pip install -r requirements-dev.txt
python -m pytest -q
```

124 tests cover every endpoint, auth and sessions, per-user history isolation, rate limits, cross-site request blocking, input validation, SQL and HTML injection, the CSP, static assets, the guest flow, the example buttons, and the verification layers (rating mapping, claim matching, reply parsing, layer order, caching, spending caps, failure fallbacks, key hygiene). All calls to Google and Anthropic are mocked. GitHub Actions runs the same tests on every push (`.github/workflows/tests.yml`).

The browser walkthrough used during development drove real Chromium through: checking while signed out, validation errors, sign-up, history (list, delete one, clear), log out and in, guest login, example buttons, the three kinds of answer label, an open-redirect attempt, and a 390px phone layout. It found no CSP violations.

## Project structure

```
app/                FastAPI backend
  main.py             app factory, security headers + CSP, pages, /api/health, /api/model-info
  verify.py           the three layers + `python -m app.verify` diagnostic
  routes_auth.py      register, login, guest, logout, me
  routes_check.py     /api/check, /api/history
  db.py  deps.py  schemas.py  security.py  model.py  config.py  seed.py
ml/                 text.py (shared cleaning), train.py, model.joblib, metrics.json
frontend/           index.html, login.html, history.html, assets/{css,js,fonts,vendor/draco}
web-src/            scene.js (planet) + build.mjs; `npm install && npm run build` rebuilds the bundle
tests/              pytest suites
.github/workflows/  CI
Dockerfile  render.yaml  .env.example
```

## API

| Method and path | Purpose |
|---|---|
| `POST /api/check` `{headline}` | `{verdict: "fake"\|"real", headline, saved, id, basis: "fact-check"\|"web"\|"writing", detail, source: {name, url}\|null}`. Saves to history when signed in. |
| `GET /api/history?limit&offset` | Signed-in user's checks, newest first. 401 if signed out. |
| `DELETE /api/history/{id}`, `DELETE /api/history` | Delete one check, or all of the user's checks. |
| `POST /api/auth/register`, `/login` | `{email, password}` (8 to 128 characters). Sets an HttpOnly cookie. |
| `POST /api/auth/guest` | One-click private account. |
| `POST /api/auth/logout`, `GET /api/auth/me` | End the session, or ask who is signed in. |
| `GET /api/model-info` | Held-out scores of the wording model from its last training run. |
| `GET /api/health` | Liveness, whether the model loaded, and which verification layers are on. |

Errors are JSON: `{"detail": "plain-language message"}`.

## Security notes

Passwords are hashed with scrypt with a per-user salt. Session tokens are random, stored only as HMAC hashes, expire, and are deleted on logout. Every query is parameterized. Headlines and source links are rendered as text or validated `http(s)` links, never as HTML. The CSP forbids inline script and style. Cross-site POSTs are rejected, request bodies are capped at 10 KB, auth and check endpoints are rate limited per address, and login gives the same reply and takes the same time for unknown emails. API keys live only in environment variables and are kept out of logs. Rate limits are per address as reported by the host's forwarding header, which a determined attacker could spoof, so `LLM_DAILY_LIMIT` and a spend limit in the Anthropic console are the real guard on cost.

## The wording model and its data

Trained on the public FakeNewsNet headlines (PolitiFact and GossipCop): 21,222 headlines after cleaning (16,107 real, 5,115 fake). On a 20% held-out split: **83.6% accuracy**, macro F1 0.78. Fake-class precision is 0.65 and recall 0.70. By source: **84.2% on entertainment headlines, 69.9% on political ones** (196 test headlines, so rough). These numbers describe the wording model alone, not the fact-check and web layers.

Retrain: clone https://github.com/KaiDMML/FakeNewsNet, then `python -m ml.train --data <clone>/dataset`. Check that dataset's terms before reusing it outside this project. `metrics.json` is rewritten and the site shows the new numbers automatically.

## Assumptions and known gaps

- **The fact-check and web layers were tested against mocked responses only.** The build environment blocked Google's and Anthropic's hosts, so request and reply shapes come from their documentation and were never run against the live services. Run `python -m app.verify "<headline>"` once with your keys; it tells you what is wrong, if anything.
- **Coverage is limited.** The Fact Check API only knows claims a fact-checker has already reviewed, and a web check is only as good as what can be found, so brand-new stories often come back inconclusive. Those fall to the labelled style-only guess, which can be wrong: the wording model misses calmly worded fakes and sometimes flags plain true headlines. Claude's web check can also be wrong. Nothing here is a guarantee.
- The wording model's training headlines are English and from two sources (mostly US politics and celebrity gossip), so other topics and regions, including Indian news and health claims, score worse than the held-out figure suggests.
- **Planet assets:** the Earth model and textures load from the URL in `PLANET_ASSET_BASE` (default: the bucket from the original Ascend spec). That host was blocked where this was built, so the real model was **not** loaded in testing; only the built-in fallback planet (used automatically if the assets fail to load) was verified. The real asset also needs that bucket to allow cross-origin requests. If it does not load, the fallback planet appears and everything else works.
- One server process only: the rate limiter and caches live in memory, and SQLite suits a single instance. Move to Postgres and Redis to scale out. Memory use is about 225 MB, within Render's 512 MB free tier.
- No email verification or password reset. A forgotten password means a new account (or a guest).
- Visitors whose browser blocks WebGL see a plain dark background; everything still works.

## Third-party code and licence

This repository includes: three.js r143 (MIT, notice in `frontend/assets/js/scene.bundle.js.LEGAL.txt`), Lenis (MIT, https://github.com/darkroomengineering/lenis, bundled into the same file), the Inter font (SIL OFL, `frontend/assets/fonts/LICENSE-inter.txt`) and the Draco decoder (Apache-2.0, see `frontend/assets/vendor/draco/NOTICE.txt`). The wording model was trained on FakeNewsNet; check its terms.

No `LICENSE` file for this project's own code is included. Add one before publishing (MIT is a common choice for hackathon projects), otherwise others have no permission to reuse it.
=======
# headline-check
Evidence-first Fake News Detection
Headline Check 🌐

Evidence First, A Guess Second

Headline Check is an evidence-first fake news detection application that combines machine learning predictions with fact-checking and news evidence to help users evaluate news headlines.

✨ Features

- Real/Fake headline classification
- Machine learning-based predictions
- Evidence-first verification approach
- Clear prediction results
- Awareness of model limitations

🛠️ Technology Stack

- Python
- FastAPI
- Scikit-learn
- Joblib
- Uvicorn
- HTTPX

📊 Model Evaluation

The application currently displays the following evaluation figures:

- 84% overall accuracy
- 70% fake headline detection
- 88% real headline recognition

These figures should be interpreted according to the evaluation dataset and test methodology.

🚀 Running Locally

Clone the repository:

git clone YOUR_REPOSITORY_URL
cd headline-check

Install dependencies:

pip install -r requirements.txt

Start the application:

python -m uvicorn app.main:app --port 8000

⚠️ Limitations

- Predictions are not definitive proof of truth or falsehood.
- Political and unusual headlines may be harder to classify.
- Independent verification using original sources is recommended.

🎯 Project Goal

To encourage responsible news consumption by putting evidence before assumptions.

---

Project: Headline Check
Category: Machine Learning / Fake News Detection
>>>>>>> origin/main
