import json
import os
import sys

from mcp_sdd.config import get_settings
from mcp_sdd.host_cli import handle

allowed = {
    "host_health",
    "archive_project",
    "snapshot_requirements",
    "approve_requirements",
    "execute_tasks",
    "check_closure",
    "accept_execution",
}
payload = json.load(sys.stdin)
if payload.get("action") not in allowed:
    raise ValueError("Host action is not allowlisted")

def archive_project(request):
    from uuid import UUID
    from sqlalchemy import select
    from mcp_sdd.db.models.core import AuditLog, Change, Project
    from mcp_sdd.host_cli import _host_session_scope

    # Host-only lifecycle transition. Lock the owner before checking all changes,
    # including changes created outside this instance of SDD.
    with _host_session_scope() as session:
        project = session.scalar(select(Project).where(
            Project.project_id == UUID(request["project_id"]),
            Project.name == request["project_name"],
            Project.local_path == request["local_path"],
        ).with_for_update())
        if project is None or project.status not in ("active", "archived"):
            return {"archived": False, "reason": "identity"}
        if project.status == "archived":
            return {"archived": True}
        changes = session.scalars(select(Change).where(
            Change.project_id == project.project_id
        ).with_for_update())
        if any(change.status not in ("completed", "archived") for change in changes):
            return {"archived": False, "reason": "open_changes"}
        project.status = "archived"
        session.add(AuditLog(
            tool="archive_project", project_id=project.project_id,
            result="success", payload_json={"actor": "local:sdd-v4"},
        ))
    return {"archived": True}


settings = get_settings()
if payload["action"] in ("snapshot_requirements", "approve_requirements"):
    os.environ.setdefault("MCP_SDD_HOST_DATABASE_URL", str(settings.database_url))
os.environ["MCP_SDD_HOST_USER_ID"] = str(payload.pop("host_user_id", "") or "local:sdd-v4")

try:
    if payload["action"] == "host_health":
        from sqlalchemy import create_engine, text

        engine = create_engine(os.environ["MCP_SDD_HOST_DATABASE_URL"], pool_pre_ping=True)
        try:
            with engine.connect() as connection:
                result = connection.execute(text("select current_user, current_database()")).one()
            print(json.dumps({
                "ok": True,
                "data": {"user": result[0], "database": result[1]},
            }, separators=(",", ":")))
            sys.exit(0)
        finally:
            engine.dispose()
    if payload["action"] == "check_closure":
        from v4_guard import guard
        from mcp_sdd.host_cli import _host_session_scope
        with _host_session_scope() as session:
            guard(session,payload)
        data = {"ok":True}
    elif payload["action"] in ("execute_tasks", "accept_execution"):
        from v4_execution import Execution
        execution = Execution(payload)
        data = execution.execute(payload) if payload["action"] == "execute_tasks" else execution.accept()
    else:
        data = archive_project(payload) if payload["action"] == "archive_project" else handle(payload)
    print(json.dumps({"ok": True, "data": data}, separators=(",", ":")))
except Exception as exc:
    original = getattr(exc, "orig", None)
    sqlstate = getattr(original, "sqlstate", None) or getattr(original, "pgcode", None)
    safe_message = (
        str(exc)
        if type(exc).__name__ in ("ClosureError", "ValueError")
        else "MCP-SDD host decision failed"
    )
    print(json.dumps({
        "ok": False,
        "error": safe_message,
        "error_type": type(exc).__name__,
        "sqlstate": sqlstate,
    }, separators=(",", ":")))
    sys.exit(2)
