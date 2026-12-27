"""Private local conversation memory with optional SQLite FTS5 indexing.

This is a separate sidecar database; it never migrates or writes the ERP database.
"""
from __future__ import annotations

import re
import sqlite3
import threading
from pathlib import Path
from typing import Any


class AIConversationMemory:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.fts_available = False
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(str(self.path), timeout=5)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA synchronous=NORMAL")
        connection.execute("PRAGMA busy_timeout=5000")
        return connection

    def _initialize(self) -> None:
        with self._lock, self._connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)")
            try:
                db.execute("CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(content, content='messages', content_rowid='id', tokenize='unicode61')")
                db.executescript("""
                    CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
                      INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
                    END;
                    CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
                      INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, old.content);
                    END;
                    CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
                      INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, old.content);
                      INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
                    END;
                """)
                indexed = db.execute("SELECT COUNT(*) FROM messages_fts").fetchone()[0]
                actual = db.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
                if indexed != actual:
                    db.execute("INSERT INTO messages_fts(messages_fts) VALUES ('rebuild')")
                self.fts_available = True
            except sqlite3.OperationalError:
                self.fts_available = False

    def add_many(self, messages: list[dict[str, Any]]) -> int:
        accepted = []
        for message in messages[-100:]:
            if not isinstance(message, dict):
                continue
            role = "user" if message.get("role") == "user" else "assistant"
            content = str(message.get("text") or message.get("content") or "").strip()[:16000]
            if not content:
                continue
            created_at = str(message.get("at") or message.get("createdAt") or "")[:40]
            accepted.append((role, content, created_at))
        if not accepted:
            return 0
        with self._lock, self._connect() as db:
            # Frontend sends a bounded snapshot after each turn; replace it to avoid
            # duplicating the same messages in the FTS index.
            db.execute("DELETE FROM messages")
            db.executemany("INSERT INTO messages(role,content,created_at) VALUES (?,?,?)", accepted)
        return len(accepted)

    @staticmethod
    def _fts_query(query: str) -> str:
        tokens = re.findall(r"[\w\u0600-\u06ff]+", str(query or ""), flags=re.UNICODE)[:12]
        return " AND ".join('"' + token.replace('"', '""') + '"' for token in tokens)

    def search(self, query: str, limit: int = 30) -> list[dict[str, str]]:
        text = str(query or "").strip()[:200]
        if not text:
            return []
        bounded = max(1, min(100, int(limit)))
        with self._lock, self._connect() as db:
            if self.fts_available:
                expression = self._fts_query(text)
                if not expression:
                    return []
                rows = db.execute("""
                    SELECT m.role,m.content,m.created_at FROM messages_fts f
                    JOIN messages m ON m.id=f.rowid
                    WHERE messages_fts MATCH ? ORDER BY m.id DESC LIMIT ?
                """, (expression, bounded)).fetchall()
            else:
                # FTS5 is optional on some bundled SQLite builds. Preserve
                # multi-word search semantics without requiring an exact phrase.
                tokens = re.findall(r"[\\w\\u0600-\\u06ff]+", text, flags=re.UNICODE)[:12]
                if not tokens:
                    return []
                clauses = " AND ".join("content LIKE ? ESCAPE '\\\\'" for _ in tokens)
                patterns = tuple("%" + token.replace("\\\\", "\\\\\\\\").replace("%", "\\\\%").replace("_", "\\\\_") + "%" for token in tokens)
                rows = db.execute(
                    "SELECT role,content,created_at FROM messages WHERE " + clauses + " ORDER BY id DESC LIMIT ?",
                    patterns + (bounded,),
                ).fetchall()
        return [{"role": row["role"], "text": row["content"], "at": row["created_at"]} for row in rows]

    def clear(self) -> None:
        with self._lock, self._connect() as db:
            db.execute("DELETE FROM messages")
            if self.fts_available:
                db.execute("INSERT INTO messages_fts(messages_fts) VALUES ('rebuild')")
