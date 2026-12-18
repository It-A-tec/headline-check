Headline Check

An evidence-first approach to detecting fake news.

Headline Check is a fake news detection application I built as part of Doomsnight 2026 — Earth 616, Problem 03.

The idea behind the project is simple: a headline shouldn't be labelled real or fake just because a machine-learning model thinks it looks that way. Whenever possible, the application should look for actual evidence before making a decision.

I built it around three verification layers, with a machine-learning model as the final fallback.

---

The Application

Headline Check lets users submit a news headline and receive a verdict with an explanation of how that verdict was reached.

The interface also includes example headlines, guest access, user accounts and a private history of previous checks.

How It Works

The application follows three verification layers:

1. Published Fact-Checks

The application searches Google's Fact Check Tools API for previously reviewed claims. When it finds a sufficiently close match with a clear rating, it uses that rating as evidence.

2. Live Web Verification

If no suitable fact-check is available, the application can use Claude with web search to look for supporting evidence from credible sources.

This requires an Anthropic API key.

3. Machine Learning Fallback

When neither verification layer reaches a conclusion, the application uses its locally stored text-classification model to predict whether a headline is real or fake.

This result is explicitly labelled as a writing-style-based prediction, not a verified fact.

The application can also return inconclusive results rather than pretending every headline can be verified.

Technology Used

Component| Technology
Backend| Python, FastAPI
Machine Learning| Scikit-learn
Model Storage| Joblib
Frontend| HTML, CSS, JavaScript
Database| SQLite
Server| Uvicorn
Fact-checking| Google Fact Check Tools API
Web verification| Anthropic Claude
Testing| Pytest
Deployment configuration| Render

Model Performance

The locally trained wording model was evaluated using a held-out test split.

Metric| Result
Accuracy| 83.6%
Macro F1| 0.78
Fake-class precision| 0.65
Fake-class recall| 0.70

The training dataset contains 21,222 headlines from FakeNewsNet after preprocessing.

These figures describe the machine-learning fallback only. They do not represent the accuracy of the entire verification pipeline.

Running the Project Locally

You'll need Python 3.12 or 3.13.

Clone the repository:

git clone https://github.com/It-A-tec/headline-check.git
cd headline-check

Create a virtual environment:

python -m venv .venv

Activate it on Windows:

.venv\Scripts\activate

Install dependencies:

pip install -r requirements.txt

Create your environment file:

copy .env.example .env

Configure the API keys if you want to enable external verification.

Start the application:

python -m uvicorn app.main:app --port 8000

Open:

"http://localhost:8000"

The trained model is already included in the repository. Node.js is not required to run the application because the frontend's built assets are included.

API Endpoints

Method| Endpoint| Purpose
POST| "/api/check"| Check a headline
GET| "/api/history"| Retrieve check history
DELETE| "/api/history/{id}"| Delete an individual check
DELETE| "/api/history"| Clear history
POST| "/api/auth/register"| Register an account
POST| "/api/auth/login"| Log in
POST| "/api/auth/guest"| Continue as guest
POST| "/api/auth/logout"| Log out
GET| "/api/auth/me"| Check current session
GET| "/api/health"| Application health
GET| "/api/model-info"| Model evaluation information

Testing

The project includes automated tests covering:

- API endpoints and validation
- Authentication and guest sessions
- User-specific history
- Rate limiting
- Security headers and input handling
- Fact-check matching and rating interpretation
- Verification layer order
- Caching and failure handling

The test suite is run using:

pip install -r requirements-dev.txt
python -m pytest -q

GitHub Actions is configured to run the tests when changes are pushed.

Limitations and What I Learned

This project has limitations, and I think it's important to be transparent about them.

- A headline's writing style cannot establish whether a claim is true.
- Fact-checking services cannot verify every newly emerging story.
- Live web results depend on the availability and quality of external sources.
- The training data is primarily based on US political and entertainment headlines.
- Performance on Indian news and unfamiliar topics may differ significantly from the held-out evaluation results.

The external Google and Anthropic integrations were tested with mocked responses during development. They still require testing against the live services with valid API credentials.

Project Structure

headline-check/
├── app/                  # FastAPI application
├── frontend/             # User interface and assets
├── ml/                   # Training and ML model
├── tests/                # Automated tests
├── web-src/              # WebGL planet source
├── data/                 # Data directory
├── .github/workflows/    # GitHub Actions
├── Dockerfile
├── render.yaml
├── requirements.txt
└── README.md

A Note About the Project

I built Headline Check to explore how machine learning and external evidence sources can work together in a practical application.

The interesting part wasn't simply training a classifier. It was designing a system that knows when to rely on existing fact-checks, when to search for additional evidence, and when to admit that it only has a prediction based on text.

Built by It-A-tec | Doomsnight 2026 | Earth 616 | Problem 03