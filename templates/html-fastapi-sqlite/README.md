# My App

Made with Forge.

## What you need

- Python 3.11 or newer from https://www.python.org (on Windows, tick "Add python.exe to PATH")

## Run it on Windows

Open PowerShell in this folder, then:

```
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
python -m backend.seed
python run.py
```

## Run it on Mac or Linux

Open a terminal in this folder, then:

```
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m backend.seed
python run.py
```

Then open http://localhost:8000. The API is under http://localhost:8000/api.

## Other commands

| Command | What it does |
|---|---|
| `python -m pytest` | Runs the smoke tests |
| `python -m backend.seed` | Adds sample data |
