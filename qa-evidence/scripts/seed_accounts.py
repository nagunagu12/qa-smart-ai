"""Create (or reset) the synthetic review accounts on an isolated test database.

Admin = account Admin; Manager / QA Tester / Viewer = Members with that role in the Default workspace.

Usage: python seed_accounts.py <database_path> <accounts_json_out>
Random passwords are written only to the git-ignored JSON file and are never printed.
Refuses to run against the project database backend/qa_smart_ai.db.
"""
import json
import os
import secrets
import sys
from pathlib import Path

database, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2])
root = Path(__file__).resolve().parents[2]
if database == (root / "backend" / "qa_smart_ai.db").resolve():
    sys.exit("Refusing to seed review accounts into the project database.")
os.environ["QA_SMART_AI_DATABASE_PATH"] = str(database)
sys.path.insert(0, str(root))

from backend.app import auth_store  # noqa: E402
from backend.app.security import hash_password  # noqa: E402

ACCOUNTS = {
    "Admin": ("review.admin@example.test", "Review Admin"),
    "Manager": ("review.manager@example.test", "Review Manager"),
    "QA Tester": ("review.tester@example.test", "Review QA Tester"),
    "Viewer": ("review.viewer@example.test", "Review Viewer"),
}

result = {}
for role, (email, name) in ACCOUNTS.items():
    password = secrets.token_urlsafe(18)
    account_role = "Admin" if role == "Admin" else "Member"
    existing = auth_store.find_user_for_login(email)
    if existing:
        auth_store.set_password(existing["id"], hash_password(password), must_change_password=False)
        auth_store.update_user(existing["id"], {"role": account_role, "is_active": True})
        auth_store.revoke_user_sessions(existing["id"])
        user_id = existing["id"]
    else:
        user_id = auth_store.create_user(email=email, display_name=name, role=account_role,
                                         password_hash=hash_password(password), must_change_password=False)["id"]
    if role != "Admin":
        auth_store.set_member(1, user_id, role, added_by=None)
    result[role] = {"email": email, "password": password}

out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(result, indent=2), encoding="utf-8")
print(f"Seeded {len(result)} review accounts on {database.name}; credentials written to {out.name} (git-ignored).")
