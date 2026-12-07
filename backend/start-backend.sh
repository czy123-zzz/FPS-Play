#!/usr/bin/env bash
cd "$(dirname "$0")"
python3 -m pip install -r requirements.txt
python3 -m uvicorn app:app --reload --port 8000
