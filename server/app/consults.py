"""
Live consult requests: stored in SQLite with the customer's arranged photo, then (optionally)
emailed to the Kiramika inbox.

Nothing is sent to the customer automatically. Kiramika replies personally.
"""
from __future__ import annotations

import json
import os
import smtplib
import sqlite3
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path

DATA_DIR = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parent.parent / "data"))
DB_PATH = DATA_DIR / "consults.db"
IMG_DIR = DATA_DIR / "consult-images"


def _db() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    con.execute(
        """create table if not exists consults (
            id text primary key, created_at text, name text, email text, phone text,
            preferred_times text, contact_method text, message text, pieces text,
            edit_requests text, image_file text, status text default 'new')"""
    )
    return con


def save_consult(fields: dict, image_bytes: bytes | None) -> str:
    cid = uuid.uuid4().hex[:12]
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    image_file = None
    if image_bytes:
        image_file = f"{cid}.jpg"
        (IMG_DIR / image_file).write_bytes(image_bytes)
    with _db() as con:
        con.execute(
            "insert into consults values (?,?,?,?,?,?,?,?,?,?,?, 'new')",
            (
                cid,
                datetime.now(timezone.utc).isoformat(),
                fields["name"],
                fields["email"],
                fields.get("phone", ""),
                fields.get("preferred_times", ""),
                fields.get("contact_method", "video"),
                fields.get("message", ""),
                json.dumps(fields.get("pieces", [])),
                fields.get("edit_requests", ""),
                image_file,
            ),
        )
    return cid


def list_consults(limit: int = 100) -> list[dict]:
    with _db() as con:
        con.row_factory = sqlite3.Row
        rows = con.execute("select * from consults order by created_at desc limit ?", (limit,)).fetchall()
    return [dict(r) | {"pieces": json.loads(r["pieces"] or "[]")} for r in rows]


def notify_kiramika(cid: str, fields: dict, image_bytes: bytes | None) -> bool:
    """Email the request to CONSULT_TO (default info@kiramika.com) if SMTP is configured.
    Returns False (and the request stays in the database) when SMTP isn't set up."""
    host = os.environ.get("SMTP_HOST")
    if not host:
        return False
    msg = EmailMessage()
    msg["Subject"] = f"Room planner consult request: {fields['name']}"
    msg["From"] = os.environ.get("SMTP_FROM", os.environ.get("SMTP_USER", "planner@kiramika.com"))
    msg["To"] = os.environ.get("CONSULT_TO", "info@kiramika.com")
    msg["Reply-To"] = fields["email"]
    pieces = "\n".join(f"- {p.get('name')} by {p.get('artist')} ({p.get('url')})" for p in fields.get("pieces", [])) or "- none placed"
    msg.set_content(
        f"""New live consult request (#{cid})

Name: {fields['name']}
Email: {fields['email']}
Phone: {fields.get('phone') or '-'}
Prefers: {fields.get('contact_method', 'video')}
Good times: {fields.get('preferred_times') or '-'}

Pieces in their photo:
{pieces}

Photo edits they asked for:
{fields.get('edit_requests') or '-'}

Message:
{fields.get('message') or '-'}

Their arranged photo is attached. Reply to this email to reach them.
"""
    )
    if image_bytes:
        msg.add_attachment(image_bytes, maintype="image", subtype="jpeg", filename=f"consult-{cid}.jpg")
    with smtplib.SMTP(host, int(os.environ.get("SMTP_PORT", "587"))) as s:
        s.starttls()
        if os.environ.get("SMTP_USER"):
            s.login(os.environ["SMTP_USER"], os.environ.get("SMTP_PASSWORD", ""))
        s.send_message(msg)
    return True
