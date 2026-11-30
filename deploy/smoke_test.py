"""Post-deployment smoke test (read-only apart from one sign-in/sign-out with a synthetic account).

    python deploy/smoke_test.py --site https://<your-app>.vercel.app [--api https://<service>.onrender.com]
    SMOKE_EMAIL=... SMOKE_PASSWORD=... python deploy/smoke_test.py --site ...   # adds the session checks

The account must be a synthetic test account (never a real person's). The password is read from the
environment and never printed. Local simulation only: --insecure accepts a self-signed certificate.
Exit code 0 only when every executed check passes.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from urllib.parse import urlsplit

import httpx

results: list[dict] = []


def check(check_id: str, name: str, fn) -> None:
    try:
        detail = fn() or ""
        results.append({"id": check_id, "name": name, "status": "PASS", "detail": detail})
    except AssertionError as error:
        results.append({"id": check_id, "name": name, "status": "FAIL", "detail": str(error)})
    except httpx.HTTPError as error:
        results.append({"id": check_id, "name": name, "status": "FAIL", "detail": f"{type(error).__name__}: {error}"})
    print(f"{results[-1]['status']:7} {check_id} {name}" + (f"  [{results[-1]['detail']}]" if results[-1]["detail"] else ""))


def skip(check_id: str, name: str, reason: str) -> None:
    results.append({"id": check_id, "name": name, "status": "SKIPPED", "detail": reason})
    print(f"SKIPPED {check_id} {name}  [{reason}]")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", required=True, help="the public site, e.g. https://qa-smart-ai.vercel.app")
    parser.add_argument("--api", help="the API's own URL (Render), to check that docs are off")
    parser.add_argument("--insecure", action="store_true", help="accept a self-signed certificate (local simulation only)")
    parser.add_argument("--json", help="write results to this file")
    args = parser.parse_args()
    site = args.site.rstrip("/")
    client = httpx.Client(base_url=site, verify=not args.insecure, timeout=60, follow_redirects=False)

    def site_headers():
        r = client.get("/")
        assert r.status_code == 200, f"HTTP {r.status_code}"
        csp = r.headers.get("content-security-policy", "")
        assert "default-src 'self'" in csp and "frame-ancestors 'none'" in csp, f"CSP: {csp!r}"
        assert "'unsafe-inline'" not in csp and "'unsafe-eval'" not in csp, "CSP allows inline or eval"
        assert "max-age=" in r.headers.get("strict-transport-security", ""), "no HSTS"
        assert r.headers.get("x-content-type-options") == "nosniff", "no nosniff"
        assert r.headers.get("x-frame-options") == "DENY", "framing allowed"
        assert r.headers.get("referrer-policy"), "no Referrer-Policy"
        return "CSP, HSTS, nosniff, DENY, Referrer-Policy"
    check("SMOKE-01", "Site loads over HTTPS with security headers", site_headers)

    def caching():
        index = client.get("/index.html")
        html = client.get("/").text
        asset = next((part.split('"')[0] for part in html.split('src="/assets/')[1:]), None)
        assert asset, "no hashed script asset in index.html"
        cached = client.get(f"/assets/{asset}")
        assert cached.status_code == 200 and "immutable" in cached.headers.get("cache-control", ""), "assets not immutable"
        assert "no-cache" in index.headers.get("cache-control", ""), "index.html cached"
        return f"assets immutable; index.html no-cache"
    check("SMOKE-02", "Hashed assets cached; index.html revalidated", caching)

    def health():
        live = client.get("/health")
        ready = client.get("/health/ready")
        assert live.status_code == 200 and live.json().get("status") == "healthy", f"/health {live.status_code}"
        assert ready.status_code == 200 and ready.json() == {"status": "ready", "database": "ok"}, f"/health/ready {ready.status_code} {ready.text[:80]}"
        return "healthy; database ok"
    check("SMOKE-03", "API reachable through the site; database ready", health)

    def protected():
        r = client.get("/api/v1/auth/me")
        assert r.status_code == 401, f"HTTP {r.status_code}"
        assert r.headers.get("cache-control") == "no-store", "API response cacheable"
        assert "max-age=" in r.headers.get("strict-transport-security", ""), "API response without HSTS"
        for path in ("/api/v1/test-cases/manage", "/api/v1/users", "/api/v1/reports/summary"):
            assert client.get(path).status_code == 401, f"{path} reachable without a session"
        return "401 without a session; no-store"
    check("SMOKE-04", "Data endpoints require a session", protected)

    def cors():
        r = client.options("/api/v1/auth/me", headers={"Origin": "https://attacker.example",
                                                        "Access-Control-Request-Method": "GET"})
        assert "access-control-allow-origin" not in r.headers, "foreign origin allowed"
        return f"no Access-Control-Allow-Origin for a foreign origin (HTTP {r.status_code})"
    check("SMOKE-05", "Other websites cannot read the API with a user's session", cors)

    def generic_errors():
        r = client.post("/api/v1/auth/login", json={"email": "nobody@example.test", "password": "Wrong-Password-12345"})
        assert r.status_code == 401, f"HTTP {r.status_code}"
        return r.json().get("detail", "")
    check("SMOKE-06", "Sign-in errors are generic", generic_errors)

    if args.api:
        api = httpx.Client(base_url=args.api.rstrip("/"), verify=not args.insecure, timeout=60)

        def docs_off():
            statuses = {p: api.get(p).status_code for p in ("/docs", "/redoc", "/openapi.json")}
            assert all(s == 404 for s in statuses.values()), statuses
            return "docs, redoc and openapi.json return 404"
        check("SMOKE-07", "API documentation is disabled", docs_off)
    else:
        skip("SMOKE-07", "API documentation is disabled", "pass --api to check the API host directly")

    if urlsplit(site).scheme == "https" and not args.insecure:
        def redirect():
            plain = httpx.get("http://" + urlsplit(site).netloc + "/", follow_redirects=False, timeout=30)
            assert plain.status_code in (301, 302, 307, 308) and plain.headers.get("location", "").startswith("https://"), plain.status_code
            return f"HTTP {plain.status_code} to HTTPS"
        check("SMOKE-08", "Plain HTTP redirects to HTTPS", redirect)
    else:
        skip("SMOKE-08", "Plain HTTP redirects to HTTPS", "local simulation (no HTTP listener)")

    email, password = os.environ.get("SMOKE_EMAIL"), os.environ.get("SMOKE_PASSWORD")
    if email and password:
        def session():
            r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
            assert r.status_code == 200, f"sign-in HTTP {r.status_code}"
            cookie = r.headers.get("set-cookie", "")
            for flag in ("HttpOnly", "Secure", "SameSite=lax", "Path=/"):
                assert flag.lower() in cookie.lower(), f"cookie lacks {flag}"
            csrf = r.json()["csrf_token"]
            me = client.get("/api/v1/auth/me")
            assert me.status_code == 200, "session not accepted"
            workspace = me.json()["workspace"]["id"]
            # State-changing requests need the CSRF token (sign-out is deliberately exempt: it only ends
            # the caller's own session, and SameSite=Lax keeps other sites from sending the cookie).
            assert client.post(f"/api/v1/workspaces/{workspace}/select").status_code == 403, "change accepted without CSRF token"
            assert client.post(f"/api/v1/workspaces/{workspace}/select", headers={"X-CSRF-Token": csrf}).status_code == 200
            token = client.cookies.get("qa_session")
            assert client.post("/api/v1/auth/logout").status_code == 204
            replay = httpx.Client(base_url=site, verify=not args.insecure, timeout=60, cookies={"qa_session": token})
            assert replay.get("/api/v1/auth/me").status_code == 401, "old session still valid after sign-out"
            return "Secure, HttpOnly, SameSite=Lax; CSRF enforced; sign-out invalidates the session"
        check("SMOKE-09", "Session cookie flags, CSRF and sign-out", session)
    else:
        skip("SMOKE-09", "Session cookie flags, CSRF and sign-out", "set SMOKE_EMAIL and SMOKE_PASSWORD (synthetic account)")

    counts = {s: sum(r["status"] == s for r in results) for s in ("PASS", "FAIL", "SKIPPED")}
    print(f"TOTAL {len(results)}  PASS {counts['PASS']}  FAIL {counts['FAIL']}  SKIPPED {counts['SKIPPED']}")
    if args.json:
        with open(args.json, "w", encoding="utf8") as handle:
            json.dump({"site": site, "results": results}, handle, indent=2)
    return 0 if counts["FAIL"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
