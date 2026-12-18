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
