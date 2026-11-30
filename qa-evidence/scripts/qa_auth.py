"""Signed-in httpx clients for the API test scripts (session cookie + CSRF header)."""
import json
from pathlib import Path

import httpx

import os

API = os.environ.get("API_URL", "http://127.0.0.1:8120")
ACCOUNTS_FILE = Path(__file__).resolve().parents[1] / "review-accounts.local.json"


def credentials(role: str = "Admin") -> dict[str, str]:
    return json.loads(ACCOUNTS_FILE.read_text(encoding="utf-8"))[role]


def client(role: str = "Admin", **kwargs) -> httpx.Client:
    # QA_INSECURE_TLS=1: accept the local production simulation's self-signed certificate (never elsewhere).
    if os.environ.get("QA_INSECURE_TLS") == "1":
        kwargs.setdefault("verify", False)
    signed_in = httpx.Client(base_url=API, **kwargs)
    response = signed_in.post("/api/v1/auth/login", json=credentials(role))
    response.raise_for_status()
    signed_in.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return signed_in
