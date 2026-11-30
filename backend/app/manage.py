"""Administrative commands. Registration is admin-controlled, so the first Admin is created here.

Usage (from the project root, PowerShell):
    backend\\.venv\\Scripts\\python.exe -m backend.app.manage create-user --email admin@example.com --name "Admin" --role Admin
    backend\\.venv\\Scripts\\python.exe -m backend.app.manage create-user --email t@example.com --name "Tester" --role Member --workspace-id 1 --workspace-role "QA Tester"
    backend\\.venv\\Scripts\\python.exe -m backend.app.manage list-users
    backend\\.venv\\Scripts\\python.exe -m backend.app.manage create-workspace --name "Mobile QA"
    backend\\.venv\\Scripts\\python.exe -m backend.app.manage add-member --workspace-id 2 --email t@example.com --role Manager
    backend\\.venv\\Scripts\\python.exe -m backend.app.manage migrate | db-status | db-backup
    backend\\.venv\\Scripts\\python.exe -m backend.app.manage db-restore --backup <folder|file|.dump>   (stop the API first)
    db-import-sqlite --source <main SQLite file>   (copies it into PostgreSQL; the source is only read)

Passwords are prompted for without echo (or read from --password-env NAME) and are never printed.
The database is QA_SMART_AI_DATABASE_URL (PostgreSQL) when set, otherwise the SQLite file
QA_SMART_AI_DATABASE_PATH (default backend/qa_smart_ai.db).
"""
import argparse
import getpass
import os
import socket
import sqlite3
import sys
from pathlib import Path

from backend.app import auth_store, db_ops, migrations
from backend.app.auth_schemas import ACCOUNT_ROLES, WORKSPACE_ROLES, CreateUserRequest
from backend.app.database import control_database_path, database_engine, is_postgres
from backend.app.security import hash_password, password_problems


def _read_password(args: argparse.Namespace, email: str) -> str:
    if args.password_env:
        password = os.environ.get(args.password_env, "")
        if not password:
            sys.exit(f"Environment variable {args.password_env} is empty or not set.")
    else:
        password = getpass.getpass("Password: ")
        if getpass.getpass("Confirm password: ") != password:
            sys.exit("Passwords do not match.")
    problems = password_problems(password, email=email)
    if problems:
        sys.exit("Password rejected: " + " ".join(problems))
    return password


def create_user(args: argparse.Namespace) -> None:
    request = CreateUserRequest(
        email=args.email, display_name=args.name, role=args.role, temporary_password="placeholder-unused-1",
        workspace_id=args.workspace_id, workspace_role=args.workspace_role,
    )
    if request.workspace_id is not None and (request.workspace_role is None or auth_store.get_workspace(request.workspace_id) is None):
        sys.exit("Give an existing --workspace-id together with --workspace-role.")
    password = _read_password(args, request.email)
    try:
        user = auth_store.create_user(
            email=request.email, display_name=request.display_name, role=request.role,
            password_hash=hash_password(password), must_change_password=args.must_change_password,
        )
    except sqlite3.IntegrityError:
        sys.exit("A user with this email already exists.")
    if request.workspace_id is not None:
        auth_store.set_member(request.workspace_id, user["id"], request.workspace_role, added_by=None)
    auth_store.record_event("user_created", user_id=user["id"], email=user["email"],
                            detail=f"cli role={user['role']} workspace={request.workspace_id} {request.workspace_role}")
    print(f"Created {user['role']} {user['email']} (id {user['id']}).")


def list_users(_args: argparse.Namespace) -> None:
    for user in auth_store.list_users():
        state = "active" if user["is_active"] else "inactive"
        print(f"{user['id']:>4}  {user['role']:<6}  {state:<8}  {user['email']}  ({user['display_name']})")


def create_workspace(args: argparse.Namespace) -> None:
    try:
        workspace = auth_store.create_workspace(args.name.strip(), args.description.strip(), created_by=None)
    except sqlite3.IntegrityError:
        sys.exit("A workspace with this name already exists.")
    print(f"Created workspace {workspace['id']}: {workspace['name']}")


def add_member(args: argparse.Namespace) -> None:
    user = auth_store.find_user_for_login(args.email.strip().lower())
    if user is None or auth_store.get_workspace(args.workspace_id) is None:
        sys.exit("Unknown user or workspace.")
    auth_store.set_member(args.workspace_id, user["id"], args.role, added_by=None)
    print(f"{user['email']} is now {args.role} in workspace {args.workspace_id}.")


def migrate_command(_args: argparse.Namespace) -> None:
    result = migrations.migrate()
    print(f"Schema version {result['version']}. Applied: {result['applied'] or 'nothing pending'}."
          + (f" Backup: {result['backup']}" if result["backup"] else ""))


def db_status(_args: argparse.Namespace) -> None:
    if is_postgres():
        _pg_status()
        return
    database = control_database_path()
    connection = sqlite3.connect(database)
    try:
        rows = connection.execute("SELECT version, name, applied_at FROM schema_migrations ORDER BY version").fetchall()
    except sqlite3.OperationalError:
        rows = []
    finally:
        connection.close()
    print(f"Database: {database}")
    print(f"Latest available migration: v{migrations.LATEST_VERSION}")
    for version, name, applied in rows:
        print(f"  v{version}  {applied}  {name}")
    folder = database.parent / "backups"
    backups = sorted([*folder.glob(f"{database.stem}.*"), *folder.glob(f"{database.stem}-*")])  # files and full folders
    print(f"Backups ({len(backups)}):")
    for backup in backups:
        print(f"  {backup}")


def _pg_status() -> None:
    import psycopg

    from backend.app import pg

    target = control_database_path()
    auth_store.ensure_schema()
    print(f"Database: PostgreSQL {target}")
    print(f"Latest available migration: v{migrations.LATEST_VERSION}")
    with psycopg.connect(target.url, autocommit=True) as connection:
        for version, name, applied in connection.execute(
                "SELECT version, name, applied_at FROM public.schema_migrations ORDER BY version"):
            print(f"  v{version}  {applied}  {name}")
        print("Workspaces:")
        for workspace_id, name, storage, archived in connection.execute(
                "SELECT id, name, storage, is_archived FROM public.workspaces ORDER BY id"):
            label = "archived " if archived else ""
            print(f"  {workspace_id:>4}  {label}{name}  ->  schema {pg.schema_for_storage(storage)}")
    folder = db_ops._backup_dir()
    backups = sorted(folder.glob("qa_smart_ai-*.dump")) if folder.is_dir() else []
    print(f"Backups in {folder} ({len(backups)}):")
    for backup in backups:
        print(f"  {backup.name}")


def db_backup(_args: argparse.Namespace) -> None:
    result = db_ops.backup(label="full")
    manifest = result["manifest"]
    tables = manifest.get("row_counts") or {
        f"{name}:{table}": count for name, entry in manifest.get("files", {}).items()
        for table, count in entry["row_counts"].items()}
    print(f"Full {database_engine()} backup written: {result['path']}")
    print(f"  {len(tables)} tables, {sum(tables.values())} rows; manifest with checksums saved alongside.")


def _api_running(port: int = 8000) -> bool:
    with socket.socket() as probe:
        probe.settimeout(0.3)
        return probe.connect_ex(("127.0.0.1", port)) == 0


def db_restore(args: argparse.Namespace) -> None:
    if any(_api_running(port) for port in args.check_ports):
        sys.exit("An API appears to be running. Stop it before restoring a backup.")
    try:
        result = db_ops.restore(Path(args.backup))
    except (OSError, RuntimeError, ValueError) as error:
        sys.exit(f"Restore refused or failed: {error}")
    print(f"Restored {args.backup}. The data as it was before the restore was saved first: {result['safety']}")
    print("Row counts match the backup's manifest." if result["verified"]
          else "WARNING: row counts differ from the backup's manifest; check the data.")
    print("Run the application version that matches the restored schema (see db-status).")


def db_import_sqlite(args: argparse.Namespace) -> None:
    if any(_api_running(port) for port in args.check_ports):
        sys.exit("An API appears to be running. Stop it before importing.")
    try:
        report = db_ops.import_sqlite(Path(args.source))
    except (OSError, RuntimeError, ValueError) as error:
        sys.exit(f"Import refused or failed: {error}")
    rows = sum(t["rows"] for t in report["tables"].values())
    bad = [name for name, t in report["tables"].items() if not t["verified"]]
    print(f"Imported {report['workspaces']} workspace(s), {len(report['tables'])} tables, {rows} rows "
          f"into {report['target']}.")
    for name, table in report["tables"].items():
        if table["rows"]:
            state = "verified" if table["verified"] else "MISMATCH"
            print(f"  {name:<40} {table['rows']:>7} rows  {state}")
    print("Source files unchanged (SHA-256 checked)." if report["source_unchanged"]
          else "WARNING: source files changed!")
    if bad or not report["verified"]:
        sys.exit(f"Verification failed for: {', '.join(bad) or 'source files'}")
    print("Every table verified (row count and content fingerprint). Users sign in again; sessions were not copied.")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m backend.app.manage")
    commands = parser.add_subparsers(dest="command", required=True)

    create = commands.add_parser("create-user", help="Create an account (use --role Admin for the first one).")
    create.add_argument("--email", required=True)
    create.add_argument("--name", required=True)
    create.add_argument("--role", choices=ACCOUNT_ROLES, default="Admin")
    create.add_argument("--workspace-id", type=int)
    create.add_argument("--workspace-role", choices=WORKSPACE_ROLES)
    create.add_argument("--password-env", help="Read the password from this environment variable.")
    create.add_argument("--must-change-password", action="store_true", help="Require a password change at first sign-in.")
    create.set_defaults(handler=create_user)

    commands.add_parser("list-users", help="List accounts (no passwords).").set_defaults(handler=list_users)

    workspace = commands.add_parser("create-workspace", help="Create a workspace.")
    workspace.add_argument("--name", required=True)
    workspace.add_argument("--description", default="")
    workspace.set_defaults(handler=create_workspace)

    member = commands.add_parser("add-member", help="Add an account to a workspace or change its role.")
    member.add_argument("--workspace-id", type=int, required=True)
    member.add_argument("--email", required=True)
    member.add_argument("--role", choices=WORKSPACE_ROLES, required=True)
    member.set_defaults(handler=add_member)

    commands.add_parser("migrate", help="Apply pending schema migrations (backs up first).").set_defaults(handler=migrate_command)
    commands.add_parser("db-status", help="Show applied migrations and available backups.").set_defaults(handler=db_status)
    commands.add_parser("db-backup", help="Write a full, verified backup (all accounts and every workspace).").set_defaults(handler=db_backup)
    restore = commands.add_parser("db-restore", help="Restore a backup (stop the API first).")
    restore.add_argument("--backup", required=True)
    restore.add_argument("--check-ports", type=int, nargs="*", default=[8000, 8120])
    restore.set_defaults(handler=db_restore)

    importer = commands.add_parser("db-import-sqlite", help="Copy a SQLite installation into the PostgreSQL database.")
    importer.add_argument("--source", required=True, help="the main SQLite file (its workspaces/ folder is included)")
    importer.add_argument("--check-ports", type=int, nargs="*", default=[8000, 8120])
    importer.set_defaults(handler=db_import_sqlite)

    args = parser.parse_args(argv)
    args.handler(args)


if __name__ == "__main__":
    main()
