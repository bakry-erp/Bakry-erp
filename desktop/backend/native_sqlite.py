"""Native SQLite implementation for Bakry ERP Desktop.

This module deliberately keeps the JSON record envelope and SQLite schema used by
js/data/sqlite-storage-engine.js. It accepts only registered store names and a
fixed RPC vocabulary; no caller-supplied SQL is executed.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import re
import shutil
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .device_identity import get_device_fingerprint

CLEAN_DATABASE_NAME = "bakry_erp_clean_local_v1.sqlite"
LICENSE_DATABASE_NAME = "bakry_local_licenses_v1.sqlite"
SCHEMA_VERSION = 8
RECORD_NAME = re.compile(r"^[a-z][a-z0-9_]{1,63}$")
FIELD_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,63}$")
COLUMN_NAME = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
SENSITIVE_META = re.compile(r"token|secret|password|credential", re.I)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def json_dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def json_load(value: str | None) -> Any:
    return json.loads(value) if value is not None else None


class NativeSQLiteEngine:
    def __init__(self, app_root: Path, data_dir: Path):
        self.app_root = Path(app_root).resolve()
        self.schema_dir = self.app_root / "database" / "sqlite"
        self.data_dir = Path(data_dir).resolve()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.data_dir / CLEAN_DATABASE_NAME
        self.license_path = self.data_dir / LICENSE_DATABASE_NAME
        self.db: sqlite3.Connection | None = None
        self.db_name: str | None = None
        self._lock = threading.RLock()
        self._license_lock = threading.RLock()

    @staticmethod
    def _json_path_value(document: Any, path: str) -> Any:
        """Resolve the JSON path subset used by Bakry's SQLite schema/indexes."""
        if not isinstance(path, str) or not path.startswith("$"):
            raise ValueError("JSON path must start with $.")
        if path == "$":
            return document
        tokens = re.findall(r'\.([A-Za-z_][A-Za-z0-9_]*)|\[(\d+)\]|\["([^"\\]*(?:\\.[^"\\]*)*)"\]', path[1:])
        rebuilt = "".join(
            ("." + (a or c)) if (a or c) else ("[" + b + "]")
            for a, b, c in tokens
        )
        if rebuilt != path[1:]:
            raise ValueError("Unsupported JSON path.")
        value = document
        for key, index, quoted in tokens:
            if key:
                if not isinstance(value, dict):
                    return None
                value = value.get(key)
            elif index:
                if not isinstance(value, list):
                    return None
                idx = int(index)
                value = value[idx] if 0 <= idx < len(value) else None
            else:
                if not isinstance(value, dict):
                    return None
                value = value.get(quoted.replace('\\\\"', '"').replace('\\\\\\\\', '\\\\'))
        return value

    @staticmethod
    def _sqlite_json_type(value: Any) -> str:
        if value is None:
            return "null"
        if value is True:
            return "true"
        if value is False:
            return "false"
        if isinstance(value, int):
            return "integer"
        if isinstance(value, float):
            return "real"
        if isinstance(value, str):
            return "text"
        if isinstance(value, list):
            return "array"
        if isinstance(value, dict):
            return "object"
        raise ValueError("Unsupported JSON value type.")

    @classmethod
    def _register_json_compat(cls, conn: sqlite3.Connection) -> None:
        """Provide JSON1-compatible functions on SQLite builds without JSON1 (notably Win7)."""
        def parse(raw: Any) -> Any:
            if raw is None:
                return None
            if isinstance(raw, (bytes, bytearray)):
                raw = raw.decode("utf-8")
            return json.loads(str(raw))

        def json_valid(raw: Any) -> int | None:
            if raw is None:
                return None
            try:
                parse(raw)
                return 1
            except (TypeError, ValueError, UnicodeError, json.JSONDecodeError):
                return 0

        def json_canonical(raw: Any) -> str | None:
            if raw is None:
                return None
            return json_dump(parse(raw))

        def json_quote(value: Any) -> str:
            # SQLite JSON1 json_quote() serializes an SQL scalar as JSON.
            if value is None:
                return "null"
            if isinstance(value, (bytes, bytearray)):
                value = value.decode("utf-8")
            return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)

        def json_extract(raw: Any, path: str) -> Any:
            if raw is None:
                return None
            value = cls._json_path_value(parse(raw), path)
            if isinstance(value, (dict, list)):
                return json_dump(value)
            if isinstance(value, bool):
                return int(value)
            return value

        def json_type(raw: Any, path: str | None = None) -> str | None:
            if raw is None:
                return None
            value = parse(raw)
            if path is not None:
                value = cls._json_path_value(value, path)
            return cls._sqlite_json_type(value)

        # Register the complete subset used by the shipped schema. These Python
        # fallbacks replace missing JSON1 functions in the SQLite DLL bundled with
        # Python 3.8 on Windows 7. Register them on EVERY connection, including
        # backup/export/verification connections, because CHECK constraints are
        # re-evaluated by PRAGMA integrity_check on those connections.
        conn.create_function("json", 1, json_canonical, deterministic=True)
        conn.create_function("json_quote", 1, json_quote, deterministic=True)
        conn.create_function("json_valid", 1, json_valid, deterministic=True)
        conn.create_function("json_extract", 2, json_extract, deterministic=True)
        conn.create_function("json_type", -1, json_type, deterministic=True)

    def _new_connection(self, path: Path, *, uri: bool = False) -> sqlite3.Connection:
        conn = sqlite3.connect(
            str(path), timeout=20, isolation_level=None, check_same_thread=False,
            cached_statements=512, uri=uri,
        )
        conn.row_factory = sqlite3.Row
        self._register_json_compat(conn)
        return conn

    def _connect(self, path: Path) -> sqlite3.Connection:
        conn = self._new_connection(path)
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=20000")
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA temp_store=MEMORY")
        return conn

    def _backup_before_migration(self, conn: sqlite3.Connection, version: int) -> None:
        if version <= 0 or not self.db_path.exists() or self.db_path.stat().st_size < 1024:
            return
        folder = self.data_dir / "migration-safety"
        folder.mkdir(exist_ok=True)
        target = folder / f"Bakry_before_schema_{version}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.sqlite"
        dst = self._new_connection(target)
        try:
            conn.backup(dst)
        finally:
            dst.close()

    def _initialize_schema(self, conn: sqlite3.Connection) -> int:
        manifest_path = self.schema_dir / "schema-migrations.json"
        base_path = self.schema_dir / "schema-v1.sql"
        if not manifest_path.is_file() or not base_path.is_file():
            raise RuntimeError("ملفات مخطط SQLite الأصلية غير مكتملة داخل حزمة البرنامج.")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        target = int(manifest.get("latestVersion", 0))
        if target != SCHEMA_VERSION:
            raise RuntimeError(f"إصدار مخطط الحزمة غير متوقع: {target}.")
        current = int(conn.execute("PRAGMA user_version").fetchone()[0])
        if current > target:
            raise RuntimeError(f"قاعدة البيانات بإصدار أحدث ({current}) من البرنامج ({target})؛ تم إيقاف الفتح دون خفض المخطط.")
        if current == 0:
            # A brand-new DB only. Refuse to silently adopt a non-empty unversioned file.
            existing = conn.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchone()[0]
            if existing:
                raise RuntimeError("قاعدة SQLite غير مُرقّمة وبها جداول؛ أوقفنا التهيئة منعًا للمساس ببيانات غير معروفة.")
            sql = base_path.read_text(encoding="utf-8")
            conn.executescript("BEGIN IMMEDIATE;\n" + sql + "\nPRAGMA user_version=1;\nCOMMIT;")
            current = 1
        if current < target:
            self._backup_before_migration(conn, current)
        migrations = sorted(manifest.get("migrations", []), key=lambda x: int(x.get("version", 0)))
        for item in migrations:
            version = int(item.get("version", 0))
            if version <= current:
                continue
            if version != current + 1:
                raise RuntimeError(f"تسلسل ترحيلات SQLite غير متصل عند v{version}.")
            file = str(item.get("file", ""))
            path = (self.schema_dir / file).resolve()
            if path.parent != self.schema_dir.resolve() or not path.is_file():
                raise RuntimeError(f"ملف ترحيل SQLite غير موجود أو غير آمن: {file}.")
            raw = path.read_bytes()
            # Git on Windows may check out tracked SQL files with CRLF even when
            # the repository blob (and its manifest checksum) uses LF. Validate a
            # canonical LF representation so the same migration has the same SHA-256
            # on Windows, Linux, and macOS. Content other than line endings remains
            # protected by the manifest checksum.
            canonical_raw = raw.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
            digest = hashlib.sha256(canonical_raw).hexdigest()
            if digest.lower() != str(item.get("sha256", "")).lower():
                raise RuntimeError(f"فشل التحقق من بصمة ترحيل SQLite {file}.")
            sql = canonical_raw.decode("utf-8-sig")
            try:
                conn.executescript(f"BEGIN IMMEDIATE;\n{sql}\nPRAGMA user_version={version};\nCOMMIT;")
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except sqlite3.Error:
                    pass
                raise
            current = version
        if current != target:
            raise RuntimeError(f"تعذر الوصول إلى إصدار مخطط SQLite المطلوب {target} (المتاح {current}).")
        # Durable local change journal. It is an internal operational table, not a
        # business-record store, so the public schemaVersion remains unchanged.
        # Rows are inserted in the same SQLite transaction as the matching write.
        conn.execute("""CREATE TABLE IF NOT EXISTS bakry_local_change_journal (
            sequence INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at TEXT NOT NULL,
            store_name TEXT NOT NULL,
            operation TEXT NOT NULL,
            record_id TEXT,
            before_json TEXT,
            after_json TEXT
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS bakry_local_change_state (
            id INTEGER PRIMARY KEY CHECK(id=1),
            last_exported_sequence INTEGER NOT NULL DEFAULT 0
        )""")
        conn.execute("INSERT OR IGNORE INTO bakry_local_change_state(id,last_exported_sequence) VALUES(1,0)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_bakry_local_change_created ON bakry_local_change_journal(created_at)")
        integrity = conn.execute("PRAGMA quick_check(1)").fetchone()[0]
        if integrity != "ok":
            raise RuntimeError(f"فشل فحص SQLite بعد التهيئة: {integrity}.")
        return current

    def open_business(self, database_name: str = CLEAN_DATABASE_NAME) -> dict:
        if database_name != CLEAN_DATABASE_NAME:
            raise ValueError("نسخة Windows تسمح بقاعدة الأعمال المحلية المعتمدة فقط.")
        with self._lock:
            if self.db is not None:
                return self._open_result(already_open=True)
            conn = self._connect(self.db_path)
            try:
                schema_version = self._initialize_schema(conn)
                # Historical imports with intentionally unresolved legacy references are
                # permitted only when existing FK diagnostics show violations. New writes
                # still go through the same delete/relationship policies.
                fk = conn.execute("PRAGMA foreign_key_check").fetchall()
                if fk:
                    conn.execute("PRAGMA foreign_keys=OFF")
                self.db = conn
                self.db_name = database_name
                return self._open_result(schema_version=schema_version, fk_warnings=len(fk))
            except Exception:
                conn.close()
                raise

    def _open_result(self, already_open: bool = False, schema_version: int | None = None, fk_warnings: int = 0) -> dict:
        assert self.db is not None
        v = schema_version or int(self.db.execute("PRAGMA user_version").fetchone()[0])
        return {
            "opened": True, "alreadyOpen": already_open, "databaseName": self.db_name or CLEAN_DATABASE_NAME,
            "engineVersion": "1.0.0-native", "sqliteVersion": sqlite3.sqlite_version,
            "schemaVersion": v, "storageBackend": "SQLite Native / Local File",
            "liveWritesEnabled": True, "purpose": "production-local-business-database",
            "indexedDbTouched": False, "foreignKeyWarnings": fk_warnings,
        }

    def close_business(self, database_name: str = CLEAN_DATABASE_NAME) -> dict:
        with self._lock:
            if self.db is None or self.db_name != database_name:
                return {"closed": False, "alreadyClosed": True}
            try:
                self.db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            except sqlite3.Error:
                pass
            self.db.close()
            self.db = None
            self.db_name = None
            return {"closed": True, "databaseName": database_name}

    def require_db(self, database_name: str | None = None) -> sqlite3.Connection:
        if database_name not in (None, CLEAN_DATABASE_NAME):
            raise ValueError("اسم قاعدة البيانات غير معتمد.")
        if self.db is None or self.db_name != CLEAN_DATABASE_NAME:
            raise RuntimeError("قاعدة SQLite الأصلية غير مفتوحة. افتح قاعدة التشغيل أولًا.")
        return self.db

    def _tables(self, db: sqlite3.Connection) -> set[str]:
        return {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}

    def _assert_store(self, db: sqlite3.Connection, store: str) -> str:
        name = str(store or "")
        if name in {"cloud_meta", "cloud_outbox", "backup_snapshots", "file_handles"}:
            return name
        if not RECORD_NAME.fullmatch(name):
            raise ValueError(f"اسم مخزن SQLite غير صالح: {name}.")
        if "bakry_sqlite_store_registry" not in self._tables(db):
            raise RuntimeError("سجل مخازن SQLite غير جاهز.")
        row = db.execute("SELECT 1 FROM bakry_sqlite_store_registry WHERE store_name=? AND store_kind='record' AND status='active'", (name,)).fetchone()
        if not row:
            raise ValueError(f"مخزن SQLite غير مسجل أو غير نشط: {name}.")
        return name

    def _assert_sensitive_meta(self, key: Any) -> str:
        value = str(key or "")
        if not value or SENSITIVE_META.search(value) or value == "cloud_shared_session_v1":
            raise ValueError("تم منع تخزين مفتاح اعتماد أو سر داخل SQLite غير المشفرة.")
        return value

    def _index_descriptor(self, db: sqlite3.Connection, store: str, index_name: str) -> dict:
        self._assert_store(db, store)
        row = db.execute("SELECT index_kind,field_path,sql_column FROM bakry_sqlite_index_registry WHERE store_name=? AND index_name=?", (store, index_name)).fetchone()
        if not row:
            raise ValueError(f"الفهرس {index_name} غير متاح في {store}.")
        kind, field_path, sql_column = row
        if kind == "json":
            if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*", str(field_path or "")):
                raise ValueError("تعريف مسار JSON للفهرس غير آمن.")
        elif kind == "column":
            if not COLUMN_NAME.fullmatch(str(sql_column or "")):
                raise ValueError("تعريف عمود الفهرس غير آمن.")
        else:
            raise ValueError("نوع فهرس SQLite غير مدعوم.")
        return {"kind": kind, "field_path": field_path, "sql_column": sql_column}

    def _range_where(self, column: str, query: Any, params: list) -> str:
        if query is None:
            return ""
        if isinstance(query, dict) and query.get("__bakryKeyRange") is True:
            clauses = []
            if "lower" in query:
                clauses.append(f"{column} {'>' if query.get('lowerOpen') else '>='} ?")
                params.append(query["lower"])
            if "upper" in query:
                clauses.append(f"{column} {'<' if query.get('upperOpen') else '<='} ?")
                params.append(query["upper"])
            if not clauses:
                raise ValueError("نطاق مفتاح SQLite فارغ.")
            return " WHERE " + " AND ".join(clauses)
        if not isinstance(query, (str, int, float)) or isinstance(query, bool):
            raise TypeError("نوع مفتاح القراءة غير مدعوم في SQLite.")
        params.append(query)
        return f" WHERE {column}=?"

    def _index_where(self, db: sqlite3.Connection, store: str, index_name: str, query: Any, params: list) -> str:
        desc = self._index_descriptor(db, store, index_name)
        if desc["kind"] == "column":
            expr = desc["sql_column"]
            return self._range_where(expr, query, params)
        path = desc["field_path"]
        json_path = "$." + path
        type_expr = f"json_type(payload_json, '{json_path}')"
        value_expr = f"json_extract(payload_json, '{json_path}')"
        if query is None:
            return ""
        if isinstance(query, dict) and query.get("__bakryKeyRange") is True:
            clauses = []
            bound = query.get("lower", query.get("upper"))
            if isinstance(bound, bool) or not isinstance(bound, (str, int, float)):
                raise TypeError("نطاق الفهرس غير صالح.")
            jtype = "integer" if isinstance(bound, int) else "real" if isinstance(bound, float) else "text"
            clauses.append(f"{type_expr}='{jtype}'")
            if "lower" in query:
                clauses.append(f"{value_expr} {'>' if query.get('lowerOpen') else '>='} ?")
                params.append(query["lower"])
            if "upper" in query:
                clauses.append(f"{value_expr} {'<' if query.get('upperOpen') else '<='} ?")
                params.append(query["upper"])
            return " WHERE " + " AND ".join(clauses)
        if isinstance(query, bool):
            jtype, value = ("true" if query else "false"), None
        elif query is None:
            jtype, value = "null", None
        elif isinstance(query, str):
            jtype, value = "text", query
        elif isinstance(query, int):
            jtype, value = "integer", query
        elif isinstance(query, float):
            jtype, value = "real", query
        else:
            raise TypeError("قيمة الفهرس يجب أن تكون نصًا أو رقمًا أو Boolean أو null.")
        if value is None:
            return f" WHERE {type_expr}='{jtype}'"
        params.append(value)
        return f" WHERE {type_expr}='{jtype}' AND {value_expr}=?"

    def _field_rules(self, db: sqlite3.Connection, store: str) -> list[sqlite3.Row]:
        return db.execute("SELECT field_name,sql_column,field_type,nullable,required,min_value,max_value,max_length,aliases_json,default_json FROM bakry_sqlite_field_registry WHERE store_name=? ORDER BY field_name", (store,)).fetchall()

    def _normalize_record(self, db: sqlite3.Connection, store: str, value: Any) -> tuple[dict, dict]:
        if not isinstance(value, dict):
            raise TypeError(f"سجل {store} يجب أن يكون كائن JSON.")
        if any(k in ("__proto__", "prototype", "constructor") for k in value):
            raise TypeError("اسم حقل غير آمن في السجل.")
        record = json.loads(json_dump(value))
        if record.get("id") is not None and (not isinstance(record["id"], int) or isinstance(record["id"], bool) or record["id"] <= 0):
            raise TypeError("معرف السجل يجب أن يكون عددًا صحيحًا موجبًا.")
        if record.get("_cloudUuid") is not None and (not isinstance(record["_cloudUuid"], str) or len(record["_cloudUuid"]) > 160):
            raise TypeError("_cloudUuid يجب أن يكون نصًا لا يتجاوز 160 حرفًا.")
        if record.get("_cloudRevision") is not None and (not isinstance(record["_cloudRevision"], int) or record["_cloudRevision"] < 0):
            raise TypeError("_cloudRevision يجب أن يكون عددًا صحيحًا غير سالب.")
        projection: dict[str, Any] = {}
        preferred = {
            "installments": {"paymentStatus": ["status", "payment_status"]},
            "supplier_dues": {"dueStatus": ["status", "due_status"]},
            "traffic": {"trafficStatus": ["status", "traffic_status"]},
        }
        for rule in self._field_rules(db, store):
            field, column, kind = str(rule["field_name"]), str(rule["sql_column"]), str(rule["field_type"])
            if not FIELD_NAME.fullmatch(field) or not COLUMN_NAME.fullmatch(column):
                raise RuntimeError(f"تعريف حقل SQLite غير آمن في {store}.")
            aliases = json_load(rule["aliases_json"] or "[]")
            if not isinstance(aliases, list) or any(not isinstance(x, str) or not FIELD_NAME.fullmatch(x) for x in aliases):
                raise RuntimeError(f"قائمة أسماء بديلة غير آمنة للحقل {field}.")
            names = [field, *aliases]
            prefer = preferred.get(store, {}).get(field, [])
            chosen = next((n for n in [*prefer, *names] if n in record), None)
            supplied = [n for n in names if n in record]
            val = record[chosen] if chosen else None
            compat = bool(prefer)
            if chosen is not None and not compat:
                for alias in supplied:
                    if alias != chosen and json_dump(record[alias]) != json_dump(val):
                        raise TypeError(f"تعارض بين الحقل {field} وأحد أسمائه البديلة ({alias}).")
            if chosen is None:
                if int(rule["required"] or 0):
                    raise TypeError(f"الحقل {field} مطلوب في {store}.")
                if rule["default_json"] is not None:
                    val = json_load(rule["default_json"])
                elif int(rule["nullable"] or 0) == 0:
                    raise TypeError(f"الحقل {field} لا يقبل قيمة فارغة في {store}.")
            if val is None and int(rule["nullable"] or 0) == 0:
                raise TypeError(f"الحقل {field} لا يقبل null.")
            if val is not None:
                if kind == "text":
                    if not isinstance(val, str): raise TypeError(f"الحقل {field} يجب أن يكون نصًا.")
                    if rule["max_length"] is not None and len(val) > int(rule["max_length"]): raise ValueError(f"الحقل {field} تجاوز الحد الأقصى للطول.")
                elif kind == "integer":
                    if not isinstance(val, int) or isinstance(val, bool): raise TypeError(f"الحقل {field} يجب أن يكون عددًا صحيحًا.")
                elif kind == "number":
                    if not isinstance(val, (int, float)) or isinstance(val, bool): raise TypeError(f"الحقل {field} يجب أن يكون رقمًا.")
                elif kind == "boolean":
                    if val not in (True, False, 0, 1): raise TypeError(f"الحقل {field} يجب أن يكون Boolean أو 0/1.")
                if isinstance(val, (int, float)) and not isinstance(val, bool):
                    if rule["min_value"] is not None and val < float(rule["min_value"]): raise ValueError(f"الحقل {field} أقل من الحد المسموح.")
                    if rule["max_value"] is not None and val > float(rule["max_value"]): raise ValueError(f"الحقل {field} أكبر من الحد المسموح.")
            if chosen is not None or rule["default_json"] is not None:
                record[field] = val
                if compat:
                    for alias in aliases: record[alias] = val
            projection[column] = (1 if val is True or val == 1 else 0) if kind == "boolean" and val is not None else val
        # Assert serializability once all aliases/defaults are applied.
        json_dump(record)
        return record, projection

    def _delete_policy(self, db: sqlite3.Connection, store: str, record_id: Any) -> dict:
        self._assert_store(db, store)
        if store in {"cloud_meta", "cloud_outbox", "backup_snapshots", "file_handles"}:
            return {"store": store, "id": record_id, "allowed": True, "mode": "allow", "reason": "مخزن نظام.", "blockers": []}
        if not isinstance(record_id, int) or isinstance(record_id, bool) or record_id <= 0:
            try: record_id = int(record_id)
            except Exception: raise TypeError("معرف الحذف غير صالح.")
        row = db.execute("SELECT policy_mode,reason FROM bakry_sqlite_delete_policy WHERE store_name=?", (store,)).fetchone()
        mode = str(row["policy_mode"] if row else "deny")
        reason = str(row["reason"] if row else "لا توجد سياسة حذف معتمدة لهذا المخزن؛ الحذف مرفوض افتراضيًا.")
        if mode == "deny": return {"store": store, "id": record_id, "allowed": False, "mode": mode, "reason": reason, "blockers": []}
        if mode == "allow": return {"store": store, "id": record_id, "allowed": True, "mode": mode, "reason": reason, "blockers": []}
        if mode != "foreign-key": raise RuntimeError(f"سياسة حذف غير معروفة للمخزن {store}.")
        rels = db.execute("SELECT relationship_id,source_store,source_column FROM bakry_sqlite_relationship_registry WHERE target_store=? AND target_column='id' AND enforcement='foreign-key' ORDER BY relationship_id", (store,)).fetchall()
        blockers = []
        for rel in rels:
            src, col = str(rel["source_store"]), str(rel["source_column"])
            if not RECORD_NAME.fullmatch(src) or not COLUMN_NAME.fullmatch(col): raise RuntimeError("تعريف علاقة الحذف غير آمن.")
            self._assert_store(db, src)
            count = int(db.execute(f"SELECT COUNT(*) FROM {src} WHERE {col}=?", (record_id,)).fetchone()[0])
            if count: blockers.append({"relationshipId": rel["relationship_id"], "sourceStore": src, "sourceColumn": col, "count": count})
        return {"store": store, "id": record_id, "allowed": not blockers, "mode": mode, "reason": reason, "blockers": blockers}

    def _system_execute(self, db: sqlite3.Connection, store: str, op: dict) -> Any:
        method, key, value = op.get("method"), op.get("key"), op.get("value")
        if store == "cloud_meta":
            if method == "get":
                row = db.execute("SELECT value_json FROM bakry_cloud_meta WHERE key=?", (str(key),)).fetchone()
                return {"key": str(key), "value": json_load(row[0])} if row else None
            if method == "getAll": return [{"key": r[0], "value": json_load(r[1])} for r in db.execute("SELECT key,value_json FROM bakry_cloud_meta ORDER BY key")]
            if method == "count": return int(db.execute("SELECT COUNT(*) FROM bakry_cloud_meta").fetchone()[0])
            if method == "delete": db.execute("DELETE FROM bakry_cloud_meta WHERE key=?", (str(key),)); return None
            if method == "clear": db.execute("DELETE FROM bakry_cloud_meta"); return None
            if method in ("add", "put"):
                if not isinstance(value, dict) or "key" not in value or "value" not in value: raise TypeError("سجل cloud_meta غير صالح.")
                mk = self._assert_sensitive_meta(value["key"])
                encoded = json_dump(value["value"])
                if method == "add": db.execute("INSERT INTO bakry_cloud_meta(key,value_json) VALUES(?,?)", (mk, encoded))
                else: db.execute("INSERT INTO bakry_cloud_meta(key,value_json) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json", (mk, encoded))
                return mk
        if store == "cloud_outbox":
            if method == "get":
                row = db.execute("SELECT payload_json FROM bakry_cloud_outbox WHERE operation_uuid=?", (key,)).fetchone(); return json_load(row[0]) if row else None
            if method == "getAll": return [json_load(r[0]) for r in db.execute("SELECT payload_json FROM bakry_cloud_outbox ORDER BY created_at,operation_uuid")]
            if method == "count": return int(db.execute("SELECT COUNT(*) FROM bakry_cloud_outbox").fetchone()[0])
            if method == "delete": db.execute("DELETE FROM bakry_cloud_outbox WHERE operation_uuid=?", (key,)); return None
            if method == "clear": db.execute("DELETE FROM bakry_cloud_outbox"); return None
            if method in ("add", "put"):
                if not isinstance(value, dict) or not value.get("operation_uuid"): raise TypeError("سجل cloud_outbox يحتاج operation_uuid.")
                fields = [value["operation_uuid"], value.get("store_name"), value.get("record_uuid"), value.get("action"), value.get("tenant_id"), value.get("device_id"), value.get("device_mode"), value.get("created_at"), json_dump(value)]
                sql = "INSERT INTO bakry_cloud_outbox(operation_uuid,store_name,record_uuid,action,tenant_id,device_id,device_mode,created_at,payload_json) VALUES(?,?,?,?,?,?,?,?,?)"
                if method == "put": sql += " ON CONFLICT(operation_uuid) DO UPDATE SET store_name=excluded.store_name,record_uuid=excluded.record_uuid,action=excluded.action,tenant_id=excluded.tenant_id,device_id=excluded.device_id,device_mode=excluded.device_mode,created_at=excluded.created_at,payload_json=excluded.payload_json"
                db.execute(sql, fields); return value["operation_uuid"]
        if store == "backup_snapshots":
            if method == "get":
                row = db.execute("SELECT payload_json FROM bakry_backup_snapshots WHERE id=?", (key,)).fetchone(); return json_load(row[0]) if row else None
            if method == "getAll": return [json_load(r[0]) for r in db.execute("SELECT payload_json FROM bakry_backup_snapshots ORDER BY id")]
            if method == "count": return int(db.execute("SELECT COUNT(*) FROM bakry_backup_snapshots").fetchone()[0])
            if method == "delete": db.execute("DELETE FROM bakry_backup_snapshots WHERE id=?", (key,)); return None
            if method == "clear": db.execute("DELETE FROM bakry_backup_snapshots"); return None
            if method in ("add", "put"):
                if not isinstance(value, dict): raise TypeError("لقطة النسخ الاحتياطي غير صالحة.")
                item = dict(value); created = str(item.get("created_at") or utc_now())
                if item.get("id") is None:
                    cur = db.execute("INSERT INTO bakry_backup_snapshots(created_at,payload_json) VALUES(?,?)", (created, json_dump(item)))
                    item["id"] = int(cur.lastrowid); db.execute("UPDATE bakry_backup_snapshots SET payload_json=? WHERE id=?", (json_dump(item), item["id"]))
                    return item["id"]
                rid = int(item["id"]); data = [rid, created, json_dump(item)]
                if method == "add": db.execute("INSERT INTO bakry_backup_snapshots(id,created_at,payload_json) VALUES(?,?,?)", data)
                else: db.execute("INSERT INTO bakry_backup_snapshots(id,created_at,payload_json) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET created_at=excluded.created_at,payload_json=excluded.payload_json", data)
                return rid
        if store == "file_handles":
            if method == "clear": db.execute("DELETE FROM bakry_local_preferences"); return None
            if method == "getAll": return [{"key": f"local-pref:{r[0]}", "value": json_load(r[1])} for r in db.execute("SELECT key,value_json FROM bakry_local_preferences ORDER BY key")]
            if method == "count": return int(db.execute("SELECT COUNT(*) FROM bakry_local_preferences").fetchone()[0])
            pref = value.get("key") if method in ("add", "put") and isinstance(value, dict) else key
            if not isinstance(pref, str) or not pref.startswith("local-pref:") or len(pref) <= 11: raise ValueError("مقابض المجلدات لا تخزن في SQLite؛ يسمح فقط local-pref:*.")
            part = pref[len("local-pref:"):]
            if method == "get":
                row = db.execute("SELECT value_json FROM bakry_local_preferences WHERE key=?", (part,)).fetchone(); return {"key": pref, "value": json_load(row[0])} if row else None
            if method == "delete": db.execute("DELETE FROM bakry_local_preferences WHERE key=?", (part,)); return None
            if method in ("add", "put"):
                if not isinstance(value, dict) or "value" not in value: raise TypeError("تفضيل SQLite المحلي يحتاج value.")
                encoded = json_dump(value["value"])
                if method == "add": db.execute("INSERT INTO bakry_local_preferences(key,value_json) VALUES(?,?)", (part, encoded))
                else: db.execute("INSERT INTO bakry_local_preferences(key,value_json) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json", (part, encoded))
                return pref
        raise ValueError(f"عملية {method} غير مدعومة في {store}.")

    def _execute_one(self, db: sqlite3.Connection, raw_op: dict) -> Any:
        if not isinstance(raw_op, dict): raise TypeError("عملية التخزين غير صالحة.")
        store = self._assert_store(db, raw_op.get("store"))
        method = str(raw_op.get("method") or "")
        if method not in {"get", "getAll", "count", "getAllByIndex", "getByIndex", "countByIndex", "add", "put", "delete", "clear"}:
            raise ValueError(f"عملية تخزين غير مسموح بها: {method}.")
        if store in {"cloud_meta", "cloud_outbox", "backup_snapshots", "file_handles"}:
            return self._system_execute(db, store, {**raw_op, "method": method})
        if method == "get":
            row = db.execute(f"SELECT payload_json FROM {store} WHERE id=?", (raw_op.get("key"),)).fetchone(); return json_load(row[0]) if row else None
        if method in ("getAll", "count"):
            params: list[Any] = []; where = self._range_where("id", raw_op.get("query"), params)
            if method == "count": return int(db.execute(f"SELECT COUNT(*) FROM {store}{where}", params).fetchone()[0])
            count = raw_op.get("count")
            if count is not None:
                if not isinstance(count, int) or count < 0: raise TypeError("حد نتائج getAll غير صالح.")
                params.append(count)
            sql = f"SELECT payload_json FROM {store}{where} ORDER BY id" + (" LIMIT ?" if count is not None else "")
            return [json_load(r[0]) for r in db.execute(sql, params)]
        if method in ("getAllByIndex", "getByIndex", "countByIndex"):
            params = []; where = self._index_where(db, store, str(raw_op.get("indexName") or ""), raw_op.get("query"), params)
            if method == "countByIndex": return int(db.execute(f"SELECT COUNT(*) FROM {store}{where}", params).fetchone()[0])
            count = raw_op.get("count")
            if method == "getAllByIndex" and count is not None:
                if not isinstance(count, int) or count < 0: raise TypeError("حد نتائج الفهرس غير صالح.")
                params.append(count)
            sql = f"SELECT payload_json FROM {store}{where} ORDER BY id" + (" LIMIT 1" if method == "getByIndex" else " LIMIT ?" if count is not None else "")
            rows = [json_load(r[0]) for r in db.execute(sql, params)]
            return rows[0] if method == "getByIndex" and rows else None if method == "getByIndex" else rows
        if method in ("add", "put"):
            record, projection = self._normalize_record(db, store, raw_op.get("value"))
            rid = record.get("id")
            cloud_uuid = record.get("_cloudUuid")
            cloud_revision = record.get("_cloudRevision") or 0
            columns = [r[1] for r in db.execute(f"PRAGMA table_info({store})")]
            mapped = {k: v for k, v in projection.items() if k in columns and k not in {"id", "cloud_uuid", "cloud_revision", "payload_json"}}
            insert_cols = ["cloud_uuid", "cloud_revision", "payload_json", *sorted(mapped)]
            values = [cloud_uuid, cloud_revision, json_dump(record), *[mapped[k] for k in sorted(mapped)]]
            if rid is not None: insert_cols.insert(0, "id"); values.insert(0, rid)
            sql = f"INSERT INTO {store}({','.join(insert_cols)}) VALUES({','.join('?' for _ in insert_cols)})"
            if method == "put":
                keycol = "id" if rid is not None else "id"
                assignments = [f"{c}=excluded.{c}" for c in insert_cols if c != keycol]
                sql += f" ON CONFLICT(id) DO UPDATE SET {','.join(assignments)}"
            cur = db.execute(sql, values)
            final_id = rid or int(cur.lastrowid)
            if rid is None:
                record["id"] = final_id
                db.execute(f"UPDATE {store} SET payload_json=? WHERE id=?", (json_dump(record), final_id))
            return final_id
        if method == "delete":
            policy = self._delete_policy(db, store, raw_op.get("key"))
            if not policy["allowed"]:
                detail = " " + "، ".join(f"{x['sourceStore']}.{x['sourceColumn']} ({x['count']})" for x in policy["blockers"]) if policy["blockers"] else ""
                raise RuntimeError(policy["reason"] + detail)
            db.execute(f"DELETE FROM {store} WHERE id=?", (raw_op.get("key"),)); return None
        if method == "clear":
            db.execute(f"DELETE FROM {store}"); return None
        raise ValueError(f"عملية {method} غير مدعومة في {store}.")

    def _transaction(self, db: sqlite3.Connection, mode: str, callback):
        db.execute("BEGIN IMMEDIATE" if mode == "readwrite" else "BEGIN")
        try:
            result = callback()
            db.execute("COMMIT")
            return result
        except Exception:
            db.execute("ROLLBACK")
            raise

    def _validate_write(self, write: dict, index: int) -> dict:
        if not isinstance(write, dict): raise TypeError(f"كتابة رقم {index + 1} غير صالحة.")
        method = str(write.get("method") or "")
        if method not in {"add", "put", "delete", "clear"}: raise ValueError(f"كتابة غير مدعومة: {method}.")
        return {**write, "store": write.get("store"), "method": method}

    @staticmethod
    def _normalize_financial_cascade_ids(value: Any, label: str) -> list[int]:
        if not isinstance(value, list):
            raise TypeError(f"قائمة {label} غير صالحة ضمن حذف الفاتورة.")
        ids: list[int] = []
        for item in value:
            if isinstance(item, bool):
                raise TypeError(f"معرّف غير صالح ضمن {label} في حذف الفاتورة.")
            try:
                record_id = int(item)
            except (TypeError, ValueError):
                raise TypeError(f"معرّف غير صالح ضمن {label} في حذف الفاتورة.")
            if record_id <= 0 or (isinstance(item, float) and not item.is_integer()):
                raise TypeError(f"معرّف غير صالح ضمن {label} في حذف الفاتورة.")
            ids.append(record_id)
        if len(set(ids)) != len(ids):
            raise RuntimeError(f"يوجد معرّف مكرر ضمن {label} في حذف الفاتورة.")
        return sorted(ids)

    def _journaled_authorized_financial_delete(self, db: sqlite3.Connection, store: str, record_id: int) -> None:
        """Delete a verified invoice-owned financial row and journal it atomically."""
        self._assert_store(db, store)
        if store not in {"transactions", "collection_notes", "installments", "sale_guarantors"}:
            raise RuntimeError("مسار الحذف المرتبط بالفاتورة لا يسمح بهذا المخزن.")
        row = db.execute(f"SELECT payload_json FROM {store} WHERE id=?", (record_id,)).fetchone()
        if not row:
            raise RuntimeError(f"سجل {store} المطلوب حذفه لم يعد موجودًا؛ تم إيقاف العملية.")
        before = json_load(row["payload_json"])
        cursor = db.execute(f"DELETE FROM {store} WHERE id=?", (record_id,))
        if cursor.rowcount != 1:
            raise RuntimeError(f"تعذر التحقق من حذف سجل {store}؛ تم إيقاف العملية.")
        db.execute(
            "INSERT INTO bakry_local_change_journal(created_at,store_name,operation,record_id,before_json,after_json) VALUES(?,?,?,?,?,NULL)",
            (utc_now(), store, "delete", str(record_id), json_dump(before)),
        )

    def _journaled_authorized_financial_update(self, db: sqlite3.Connection, store: str, record_id: int, value: dict) -> None:
        """Update a protected financial row only inside an approved invoice-return transaction."""
        self._assert_store(db, store)
        before_row = db.execute(f"SELECT id,payload_json FROM {store} WHERE id=?", (record_id,)).fetchone()
        if before_row is None:
            raise RuntimeError(f"سجل الحركة المالية {record_id} لم يعد موجودًا؛ تم إيقاف المرتجع.")
        before = json_load(before_row["payload_json"])
        after_json = json_dump(value)
        db.execute(
            f"UPDATE {store} SET payload_json=?, sale_id=NULL, installment_id=NULL, source_kind=?, source_id=? WHERE id=?",
            (after_json, value.get("sourceKind"), value.get("sourceId"), record_id),
        )
        if db.execute("SELECT changes()").fetchone()[0] != 1:
            raise RuntimeError(f"تعذر حفظ أرشيف الحركة المالية {record_id}؛ تم إيقاف المرتجع.")
        db.execute(
            "INSERT INTO bakry_local_change_journal(created_at,store_name,operation,record_id,before_json,after_json) VALUES(?,?,?,?,?,?)",
            (utc_now(), store, "put", str(record_id), json_dump(before), after_json),
        )

    @staticmethod
    def _normalize_legacy_invoice_customer(value: Any) -> str:
        text = str(value or "").strip()
        text = re.sub(r"[أإآ]", "ا", text)
        text = text.replace("ى", "ي").replace("ة", "ه")
        return re.sub(r"\s+", " ", text).lower()

    def _execute_sale_invoice_return(self, db: sqlite3.Connection, plan: dict) -> dict:
        """Atomically archive invoice receipts, retain a single refund voucher, and detach invoice dependents."""
        if not isinstance(plan, dict) or plan.get("type") != "sale-invoice-return-v1":
            raise TypeError("طلب مرتجع الفاتورة غير معروف؛ لم يتم تغيير أي بيانات.")
        sale_id = plan.get("saleId")
        if isinstance(sale_id, bool):
            raise TypeError("معرّف الفاتورة غير صالح ضمن المرتجع.")
        try:
            sale_id = int(sale_id)
        except (TypeError, ValueError):
            raise TypeError("معرّف الفاتورة غير صالح ضمن المرتجع.")
        if sale_id <= 0:
            raise TypeError("معرّف الفاتورة غير صالح ضمن المرتجع.")
        invoice_no = str(plan.get("invoiceNo") or "").strip().upper()
        customer_id = plan.get("customerId")
        refund_amount = plan.get("refundAmount")
        token = str(plan.get("returnToken") or "").strip()
        refund_tx_id = plan.get("refundTransactionId")
        try:
            customer_id = int(customer_id)
            refund_amount = float(refund_amount)
            refund_tx_id = None if refund_tx_id is None else int(refund_tx_id)
        except (TypeError, ValueError):
            raise TypeError("بيانات مرتجع الفاتورة غير مكتملة أو غير صالحة.")
        if not re.fullmatch(r"INV-[A-Z0-9-]+", invoice_no) or customer_id <= 0 or refund_amount < 0 or not token:
            raise TypeError("بيانات مرتجع الفاتورة غير مكتملة أو غير صالحة.")
        if refund_amount > 0 and (refund_tx_id is None or refund_tx_id <= 0):
            raise RuntimeError("حركة رد المبلغ غير موجودة ضمن طلب المرتجع؛ أوقفنا العملية.")
        if refund_amount <= 0 and refund_tx_id is not None:
            raise RuntimeError("لا يجوز إنشاء سند رد بمبلغ صفر؛ أوقفنا العملية.")

        sale_row = db.execute("SELECT payload_json FROM sales WHERE id=?", (sale_id,)).fetchone()
        sale = json_load(sale_row["payload_json"]) if sale_row else None
        if not isinstance(sale, dict) or int(sale.get("id") or 0) != sale_id:
            raise RuntimeError("الفاتورة لم تعد موجودة داخل SQLite؛ أعد الفحص قبل المرتجع.")
        if str(sale.get("invoiceNo") or "").strip().upper() != invoice_no or int(sale.get("customerId") or 0) != customer_id:
            raise RuntimeError("تغيرت هوية الفاتورة أو العميل منذ فتح شاشة المرتجع؛ لم يتم تغيير أي بيانات.")

        unit_id = plan.get("unitId")
        if unit_id is not None:
            if isinstance(unit_id, bool):
                raise TypeError("قطعة المخزون المحددة غير صالحة ضمن المرتجع.")
            unit_id = int(unit_id)
            if unit_id <= 0 or int(sale.get("unitId") or 0) != unit_id:
                raise RuntimeError("قطعة المخزون المحددة لا تطابق الفاتورة؛ أوقفنا المرتجع لحماية المخزون.")
            if not db.execute("SELECT id FROM units WHERE id=?", (unit_id,)).fetchone():
                raise RuntimeError("قطعة المخزون غير موجودة؛ أوقفنا المرتجع لحماية الشاسيه والموتور.")
            if db.execute("SELECT id FROM sales WHERE unit_id=? AND id<>?", (unit_id, sale_id)).fetchone():
                raise RuntimeError("قطعة المخزون مرتبطة بفاتورة بيع أخرى؛ لا يمكن إعادتها للمخزون بأمان.")

        expected_installments = self._normalize_financial_cascade_ids(plan.get("installmentIds"), "أقساط الفاتورة")
        expected_transactions = self._normalize_financial_cascade_ids(plan.get("transactionIds"), "حركات الفاتورة")
        expected_legacy = self._normalize_financial_cascade_ids(plan.get("legacyTransactionIds") or [], "الحركات التاريخية")
        expected_notes = self._normalize_financial_cascade_ids(plan.get("collectionNoteIds"), "ملاحظات التحصيل")
        expected_guarantors = self._normalize_financial_cascade_ids(plan.get("saleGuarantorIds"), "روابط الضامنين")
        if any(item not in expected_transactions for item in expected_legacy):
            raise RuntimeError("قائمة الحركات التاريخية لا تطابق قائمة حركات الفاتورة.")

        installment_rows = db.execute("SELECT id,payload_json,sale_id FROM installments WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id", (sale_id, sale_id)).fetchall()
        installment_ids = [int(row["id"]) for row in installment_rows]
        if sorted(expected_installments) != sorted(installment_ids):
            raise RuntimeError("تعذر تنفيذ المرتجع بأمان: سجلات أقساط الفاتورة الفعلية لا تطابق ما جهزته الشاشة.")
        installment_set = set(installment_ids)

        note_sql = "SELECT id,payload_json FROM collection_notes WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=?"
        note_params: list[Any] = [sale_id, sale_id]
        if installment_ids:
            marks = ",".join("?" for _ in installment_ids)
            note_sql += f" OR installment_id IN ({marks}) OR json_extract(payload_json,'$.installmentId') IN ({marks})"
            note_params.extend(installment_ids); note_params.extend(installment_ids)
        note_rows = db.execute(note_sql + " ORDER BY id", note_params).fetchall()
        if sorted(expected_notes) != sorted(int(row["id"]) for row in note_rows):
            raise RuntimeError("تعذر تنفيذ المرتجع بأمان: ملاحظات التحصيل الفعلية لا تطابق ما جهزته الشاشة.")

        guarantor_rows = db.execute("SELECT id,payload_json FROM sale_guarantors WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id", (sale_id, sale_id)).fetchall()
        if sorted(expected_guarantors) != sorted(int(row["id"]) for row in guarantor_rows):
            raise RuntimeError("تعذر تنفيذ المرتجع بأمان: روابط الضامنين الفعلية لا تطابق ما جهزته الشاشة.")

        all_tx_rows = db.execute("SELECT id,payload_json,sale_id,installment_id,purchase_id FROM transactions ORDER BY id").fetchall()
        direct_categories = {"مبيعات كاش", "مقدم قسط", "عكس مقدم بيع", "رد مقدم بيع", "مرتجع تحصيل", "استرداد عميل"}
        installment_categories = {"قسط شهري", "عكس تحصيل قسط"}
        receipt_categories = {"مبيعات كاش", "مقدم قسط", "قسط شهري"}
        reversal_categories = {"عكس تحصيل قسط", "عكس مقدم بيع", "رد مقدم بيع", "مرتجع تحصيل", "استرداد عميل", "مرتجع فاتورة"}
        customer_row = db.execute("SELECT payload_json FROM customers WHERE id=?", (customer_id,)).fetchone()
        customer = json_load(customer_row["payload_json"]) if customer_row else None
        customer_name = str((customer or {}).get("name") or "").strip()
        if not customer_name:
            raise RuntimeError("لا يمكن تأكيد ملكية الإيصالات التاريخية دون اسم عميل محفوظ؛ أوقفنا المرتجع.")
        duplicate_sales = []
        for row in db.execute("SELECT id,payload_json FROM sales"):
            record = json_load(row["payload_json"]) or {}
            if str(record.get("invoiceNo") or "").strip().upper() == invoice_no and int(record.get("customerId") or 0) == customer_id:
                duplicate_sales.append(int(row["id"]))
        if duplicate_sales != [sale_id]:
            raise RuntimeError("رقم الفاتورة مكرر لنفس العميل؛ تعذر إسناد الحركات القديمة بأمان.")

        safe_legacy: list[int] = []
        ambiguous: list[int] = []
        allowed_legacy = receipt_categories | (reversal_categories - {"مرتجع فاتورة"})
        for row in all_tx_rows:
            tx = json_load(row["payload_json"]) or {}
            if tx.get("sourceKind", tx.get("source_kind")) in {"invoice_return_history", "invoice_return"}:
                continue
            category = str(tx.get("category") or "")
            description = str(tx.get("description") or "")
            invoice_match = re.search(r"\b(INV-[A-Z0-9-]+)\b", description, re.I)
            if category not in allowed_legacy or not invoice_match or invoice_match.group(1).upper() != invoice_no:
                continue
            stable_sale = int(tx.get("saleId") or row["sale_id"] or 0)
            stable_installment = int(tx.get("installmentId") or row["installment_id"] or 0)
            stable_purchase = int(tx.get("purchaseId") or row["purchase_id"] or 0)
            if stable_sale or stable_installment or stable_purchase:
                continue
            ref_id = int(tx.get("refId") or 0)
            if ref_id and (ref_id == sale_id or ref_id in installment_set):
                continue
            if ref_id and (db.execute("SELECT id FROM sales WHERE id=?", (ref_id,)).fetchone() or db.execute("SELECT id FROM installments WHERE id=?", (ref_id,)).fetchone()):
                ambiguous.append(int(row["id"])); continue
            named = re.search(r"(?:للعميل|العميل)\s*\(([^)]*)\)", description)
            if not named:
                ambiguous.append(int(row["id"])); continue
            if self._normalize_legacy_invoice_customer(named.group(1)) != self._normalize_legacy_invoice_customer(customer_name):
                continue
            if category in direct_categories:
                safe_legacy.append(int(row["id"])); continue
            if not installment_ids and str(sale.get("type") or "") == "installment":
                safe_legacy.append(int(row["id"])); continue
            number_match = re.search(r"(?:للقسط|القسط|قسط\s+شهري|قسط)\s*(?:رقم\s*)?[\(#]?\s*(\d+)\s*\)?", description, re.I)
            number = int(number_match.group(1)) if number_match else None
            matches = [json_load(x["payload_json"]) or {} for x in installment_rows if int((json_load(x["payload_json"]) or {}).get("installmentNumber") or 0) == (number or -1)]
            if number and len(matches) == 1:
                safe_legacy.append(int(row["id"]))
            else:
                ambiguous.append(int(row["id"]))
        if ambiguous:
            raise RuntimeError(f"توجد {len(ambiguous)} حركة تاريخية غير قابلة للربط الآمن بهذه الفاتورة؛ أوقفنا المرتجع دون تغيير أي بيانات.")
        safe_legacy = sorted(set(safe_legacy))

        direct_rows = []
        for row in all_tx_rows:
            tx = json_load(row["payload_json"]) or {}
            if tx.get("sourceKind", tx.get("source_kind")) in {"invoice_return_history", "invoice_return"}:
                continue
            category = str(tx.get("category") or "")
            ref_id = int(tx.get("refId") or 0)
            direct_sale = int(tx.get("saleId") or row["sale_id"] or 0) == sale_id
            direct_installment = int(tx.get("installmentId") or row["installment_id"] or 0) in installment_set
            legacy_sale = category in direct_categories and ref_id == sale_id
            legacy_installment = category in installment_categories and ref_id in installment_set
            if direct_sale or direct_installment or legacy_sale or legacy_installment:
                direct_rows.append(row)
        by_id = {int(row["id"]): row for row in direct_rows}
        by_id.update({int(row["id"]): row for row in all_tx_rows if int(row["id"]) in set(safe_legacy)})
        transaction_rows = [by_id[key] for key in sorted(by_id)]
        actual_tx_ids = [int(row["id"]) for row in transaction_rows]
        if sorted(expected_transactions) != actual_tx_ids:
            raise RuntimeError("تعذر تنفيذ المرتجع بأمان: حركات الخزنة الفعلية لا تطابق ما جهزته الشاشة؛ لم يتم تغيير أي بيانات.")
        if sorted(expected_legacy) != safe_legacy:
            raise RuntimeError("تعذر تنفيذ المرتجع بأمان: الحركات التاريخية المثبتة لا تطابق ما جهزته الشاشة.")

        net_cents = 0
        for row in transaction_rows:
            tx = json_load(row["payload_json"]) or {}
            category = str(tx.get("category") or "")
            kind = str(tx.get("type") or tx.get("transactionType") or "")
            amount = float(tx.get("amount") or 0)
            if amount < 0:
                raise RuntimeError(f"المبلغ في الحركة {tx.get('code') or row['id']} غير صالح؛ لم نعتمد المرتجع.")
            cents = round(amount * 100)
            if category in receipt_categories:
                if kind != "قبض":
                    raise RuntimeError(f"نوع حركة التحصيل {tx.get('code') or row['id']} غير متوافق مع تصنيفها؛ أوقفنا المرتجع.")
                net_cents += cents
            elif category in reversal_categories:
                if kind != "صرف":
                    raise RuntimeError(f"نوع حركة العكس {tx.get('code') or row['id']} غير متوافق مع تصنيفها؛ أوقفنا المرتجع.")
                net_cents -= cents
            else:
                raise RuntimeError(f"تعذر تصنيف حركة مرتبطة بالفاتورة ({tx.get('code') or row['id']}) ماليًا؛ لم ننفذ المرتجع بالتخمين.")
        if net_cents < 0:
            raise RuntimeError("إجمالي عكوسات الفاتورة أكبر من المقبوضات المسجلة؛ يلزم فحص يدوي قبل المرتجع.")
        calculated_refund = net_cents / 100
        if abs(calculated_refund - refund_amount) > 0.005:
            raise RuntimeError(f"تغير صافي المقبوضات أثناء تجهيز المرتجع. القيمة المحسوبة من SQLite {calculated_refund:.2f} ج.م؛ أعد فتح الشاشة.")
        if refund_tx_id is not None:
            if db.execute("SELECT id FROM transactions WHERE id=?", (refund_tx_id,)).fetchone():
                raise RuntimeError("معرّف سند المرتجع مستخدم بالفعل؛ أوقفنا العملية لمنع التكرار.")
            duplicate = db.execute("SELECT id FROM transactions WHERE json_extract(payload_json,'$.returnToken')=? AND json_extract(payload_json,'$.category')='مرتجع فاتورة'", (token,)).fetchone()
            if duplicate:
                raise RuntimeError("يوجد سند مرتجع سابق لنفس العملية؛ لن نكرر الخصم من الخزينة.")

        returned_at = str(plan.get("returnedAt") or utc_now())
        for row in transaction_rows:
            tx = json_load(row["payload_json"]) or {}
            original_sale_id = int(tx.get("saleId") or row["sale_id"] or sale_id)
            original_ref_id = int(tx.get("refId") or 0) or None
            original_installment_id = int(tx.get("installmentId") or row["installment_id"] or 0) or None
            if original_installment_id is None and str(tx.get("category") or "") in installment_categories and original_ref_id in installment_set:
                original_installment_id = original_ref_id
            archived = dict(tx)
            archived.update({
                "saleId": None, "installmentId": None,
                "originalSaleId": original_sale_id,
                "originalInstallmentId": original_installment_id,
                "originalInvoiceNo": invoice_no,
                "returnSaleId": sale_id,
                "returnToken": token,
                "returnStatus": "preserved-original-history",
                "sourceKind": "invoice_return_history",
                "sourceId": token,
            })
            self._journaled_authorized_financial_update(db, "transactions", int(row["id"]), archived)
        for row in note_rows:
            self._journaled_authorized_financial_delete(db, "collection_notes", int(row["id"]))
        for row in installment_rows:
            self._journaled_authorized_financial_delete(db, "installments", int(row["id"]))
        for row in guarantor_rows:
            self._journaled_authorized_financial_delete(db, "sale_guarantors", int(row["id"]))
        return {
            "saleId": sale_id, "invoiceNo": invoice_no,
            "preservedTransactions": len(transaction_rows),
            "preservedLegacyTransactions": len(safe_legacy),
            "deletedCollectionNotes": len(note_rows),
            "deletedInstallments": len(installment_rows),
            "deletedSaleGuarantors": len(guarantor_rows),
            "refundAmount": calculated_refund,
            "refundTransactionId": refund_tx_id,
            "unitId": unit_id,
            "returnedAt": returned_at,
        }

    def _validate_sale_invoice_full_cancel_bundle_writes(self, db: sqlite3.Connection, writes: list, plan: dict) -> dict:
        """Validate the complete audit/delete/detach bundle before any full-cancel write."""
        if not isinstance(plan, dict) or plan.get("type") != "sale-invoice-full-cancel-v1":
            raise TypeError("طلب الإلغاء الشامل للفاتورة غير معروف؛ لم يتم تغيير أي بيانات.")
        sale_id = int(plan.get("saleId") or 0)
        audit_log_id = int(plan.get("auditLogId") or 0)
        if sale_id <= 0 or audit_log_id <= 0:
            raise TypeError("معرّف الفاتورة أو سجل التدقيق غير صالح ضمن الإلغاء الشامل.")
        audit_writes = [
            item for item in writes
            if item.get("store") == "audit_logs" and item.get("method") == "add"
            and isinstance(item.get("value"), dict)
            and int(item["value"].get("id") or 0) == audit_log_id
        ]
        if len(audit_writes) != 1:
            raise RuntimeError("يجب حفظ سجل تدقيق واحد للإلغاء الشامل ضمن نفس معاملة SQLite.")
        snapshot = audit_writes[0]["value"].get("invoiceFullCancelSnapshot")
        if not isinstance(snapshot, dict):
            raise RuntimeError("لقطة تدقيق الإلغاء الشامل غير موجودة أو غير صالحة.")
        if (str(snapshot.get("cancelToken") or "") != str(plan.get("cancelToken") or "")
                or str(snapshot.get("invoiceNo") or "").strip().upper() != str(plan.get("invoiceNo") or "").strip().upper()
                or int((snapshot.get("sale") or {}).get("id") or 0) != sale_id
                or int((snapshot.get("sale") or {}).get("customerId") or 0) != int(plan.get("customerId") or 0)):
            raise RuntimeError("لقطة تدقيق الإلغاء الشامل غير مكتملة أو لا تطابق هوية الفاتورة والعميل.")
        if any(item.get("store") in {"customers", "guarantors"} and item.get("method") == "delete" for item in writes):
            raise RuntimeError("لا يسمح الإلغاء الشامل بحذف ملف العميل أو سجلات الضامنين الأساسية.")

        def row_ids(rows: Any, label: str) -> list[int]:
            if not isinstance(rows, list):
                raise TypeError(f"قائمة {label} داخل لقطة التدقيق غير صالحة.")
            result = []
            for row in rows:
                if not isinstance(row, dict) or isinstance(row.get("id"), bool):
                    raise RuntimeError(f"سجل غير صالح داخل لقطة تدقيق {label}.")
                try:
                    value = int(row.get("id"))
                except (TypeError, ValueError):
                    raise RuntimeError(f"معرّف غير صالح داخل لقطة تدقيق {label}.")
                if value <= 0:
                    raise RuntimeError(f"معرّف غير صالح داخل لقطة تدقيق {label}.")
                result.append(value)
            if len(set(result)) != len(result):
                raise RuntimeError(f"يوجد معرّف مكرر داخل لقطة تدقيق {label}.")
            return sorted(result)

        store_specs = [
            ("الحركات المالية", "originalTransactions", "transactionIds", "transactions"),
            ("الأقساط", "installments", "installmentIds", "installments"),
            ("ملاحظات التحصيل والوعود", "collectionNotes", "collectionNoteIds", "collection_notes"),
            ("روابط الضامنين", "saleGuarantors", "saleGuarantorIds", "sale_guarantors"),
        ]
        for label, snapshot_key, plan_key, store in store_specs:
            expected = self._normalize_financial_cascade_ids(plan.get(plan_key), label)
            captured = row_ids(snapshot.get(snapshot_key), label)
            deletes = sorted(int(item.get("key")) for item in writes
                             if item.get("store") == store and item.get("method") == "delete")
            if captured != expected or deletes != expected:
                raise RuntimeError(f"عمليات حذف {label} لا تطابق لقطة التدقيق أو خطة الإلغاء الشامل.")

        sale_deletes = [item for item in writes if item.get("store") == "sales" and item.get("method") == "delete" and int(item.get("key") or 0) == sale_id]
        if len(sale_deletes) != 1:
            raise RuntimeError("حذف الفاتورة الأصلية غير موجود مرة واحدة ضمن حزمة الإلغاء الشامل.")

        for label, snapshot_key, store, link_field in [
            ("القضايا", "detachedCases", "cases_records", "linkedSaleId"),
            ("سجلات المرور", "detachedTraffic", "traffic", "saleId"),
        ]:
            expected = row_ids(snapshot.get(snapshot_key), label)
            updates = [item for item in writes if item.get("store") == store and item.get("method") == "put"]
            actual = sorted(int(item.get("value", {}).get("id") or 0) for item in updates if isinstance(item.get("value"), dict))
            if expected != actual or any(not isinstance(item.get("value"), dict) or item["value"].get(link_field) is not None for item in updates):
                raise RuntimeError(f"فك ارتباط {label} غير مكتمل أو غير مطابق لسجل التدقيق.")
            if store == "cases_records":
                current_rows = db.execute("SELECT id,payload_json FROM cases_records ORDER BY id").fetchall()
                linked = []
                for current in current_rows:
                    record = json_load(current["payload_json"]) or {}
                    if int(record.get("linkedSaleId") or 0) == sale_id and str(record.get("partyType") or "") == "guarantor":
                        linked.append(int(current["id"]))
            else:
                current_rows = db.execute("SELECT id,payload_json,sale_id FROM traffic ORDER BY id").fetchall()
                linked = []
                for current in current_rows:
                    record = json_load(current["payload_json"]) or {}
                    if int(record.get("saleId") or current["sale_id"] or 0) == sale_id:
                        linked.append(int(current["id"]))
            if sorted(linked) != expected:
                raise RuntimeError(f"تغيرت روابط {label} منذ تجهيز الإلغاء؛ لم يتم تغيير أي بيانات.")
            expected_count = int(plan.get("detachedCaseCount" if store == "cases_records" else "detachedTrafficCount") or 0)
            if expected_count != len(expected):
                raise RuntimeError(f"عدد سجلات {label} لا يطابق خطة الإلغاء الشامل.")

        unit_id = plan.get("unitId")
        unit_after = snapshot.get("unitAfter")
        unit_before = snapshot.get("unitBefore")
        if unit_id is None:
            if unit_after is not None or unit_before is not None:
                raise RuntimeError("لقطة قطعة المخزون لا تطابق خطة الإلغاء الشامل.")
        else:
            unit_id = int(unit_id)
            if not isinstance(unit_after, dict) or int(unit_after.get("id") or 0) != unit_id:
                raise RuntimeError("قطعة المخزون في لقطة الإلغاء لا تطابق الفاتورة.")
            unit_writes = [item for item in writes if item.get("store") == "units" and item.get("method") == "put"
                           and isinstance(item.get("value"), dict) and int(item["value"].get("id") or 0) == unit_id]
            if len(unit_writes) != 1 or str(unit_writes[0]["value"].get("status") or "") != "متاح":
                raise RuntimeError("إعادة قطعة المخزون إلى الحالة متاح غير موجودة ضمن حزمة الإلغاء الشامل.")
            live_unit_row = db.execute("SELECT payload_json FROM units WHERE id=?", (unit_id,)).fetchone()
            live_unit = json_load(live_unit_row["payload_json"]) if live_unit_row else None
            if not isinstance(live_unit, dict) or not isinstance(unit_before, dict):
                raise RuntimeError("تعذر التحقق من لقطة الدراجة الحالية قبل الإلغاء.")
            for field in ("chassis", "chassisNumber", "motor", "motorNumber", "productId"):
                if live_unit.get(field) != unit_before.get(field) or unit_before.get(field) != unit_writes[0]["value"].get(field):
                    raise RuntimeError(f"بيانات {field} للدراجة تغيرت بعد المعاينة؛ أوقفنا الإلغاء لحماية المخزون.")
        return snapshot

    def _execute_sale_invoice_full_cancel(self, db: sqlite3.Connection, plan: dict) -> dict:
        """Atomically remove all invoice-owned money/installments while preserving audit and identities."""
        if not isinstance(plan, dict) or plan.get("type") != "sale-invoice-full-cancel-v1":
            raise TypeError("طلب الإلغاء الشامل للفاتورة غير معروف؛ لم يتم تغيير أي بيانات.")
        sale_id = plan.get("saleId")
        if isinstance(sale_id, bool):
            raise TypeError("معرّف الفاتورة غير صالح ضمن الإلغاء الشامل.")
        try:
            sale_id = int(sale_id)
            customer_id = int(plan.get("customerId"))
            audit_log_id = int(plan.get("auditLogId"))
        except (TypeError, ValueError):
            raise TypeError("بيانات الفاتورة أو العميل أو سجل التدقيق غير صالحة ضمن الإلغاء الشامل.")
        invoice_no = str(plan.get("invoiceNo") or "").strip().upper()
        cancel_token = str(plan.get("cancelToken") or "").strip()
        if sale_id <= 0 or customer_id <= 0 or audit_log_id <= 0 or not re.fullmatch(r"INV-[A-Z0-9-]+", invoice_no) or not cancel_token:
            raise TypeError("بيانات الإلغاء الشامل للفاتورة غير مكتملة أو غير صالحة.")

        sale_row = db.execute("SELECT payload_json,unit_id FROM sales WHERE id=?", (sale_id,)).fetchone()
        sale = json_load(sale_row["payload_json"]) if sale_row else None
        if not isinstance(sale, dict) or int(sale.get("id") or 0) != sale_id:
            raise RuntimeError("الفاتورة لم تعد موجودة داخل SQLite؛ لم يتم تغيير أي بيانات.")
        if str(sale.get("invoiceNo") or "").strip().upper() != invoice_no or int(sale.get("customerId") or 0) != customer_id:
            raise RuntimeError("تغيرت هوية الفاتورة أو العميل منذ فتح شاشة الإلغاء الشامل؛ لم يتم تغيير أي بيانات.")

        expected_installments = self._normalize_financial_cascade_ids(plan.get("installmentIds"), "أقساط الفاتورة")
        expected_transactions = self._normalize_financial_cascade_ids(plan.get("transactionIds"), "حركات الفاتورة")
        expected_legacy = self._normalize_financial_cascade_ids(plan.get("legacyTransactionIds") or [], "الحركات التاريخية")
        expected_notes = self._normalize_financial_cascade_ids(plan.get("collectionNoteIds"), "ملاحظات التحصيل والوعود")
        expected_guarantors = self._normalize_financial_cascade_ids(plan.get("saleGuarantorIds"), "روابط الضامنين")
        if any(item not in expected_transactions for item in expected_legacy):
            raise RuntimeError("قائمة الحركات التاريخية لا تطابق قائمة حركات الفاتورة.")

        unit_id = plan.get("unitId")
        if unit_id is not None:
            if isinstance(unit_id, bool):
                raise TypeError("قطعة المخزون غير صالحة ضمن الإلغاء الشامل.")
            try:
                unit_id = int(unit_id)
            except (TypeError, ValueError):
                raise TypeError("قطعة المخزون غير صالحة ضمن الإلغاء الشامل.")
            if unit_id <= 0 or int(sale.get("unitId") or 0) != unit_id:
                raise RuntimeError("قطعة المخزون المحددة لا تطابق الفاتورة؛ أوقفنا الإلغاء لحماية الشاسيه والموتور.")
            if not db.execute("SELECT id FROM units WHERE id=?", (unit_id,)).fetchone():
                raise RuntimeError("قطعة المخزون غير موجودة؛ أوقفنا الإلغاء لحماية الشاسيه والموتور.")
            if db.execute("SELECT id FROM sales WHERE unit_id=? AND id<>?", (unit_id, sale_id)).fetchone():
                raise RuntimeError("قطعة المخزون مرتبطة بفاتورة بيع أخرى؛ لا يمكن إعادتها للمخزون بأمان.")
        elif sale.get("unitId") is not None:
            raise RuntimeError("الفاتورة مرتبطة بدراجة لكن طلب الإلغاء لم يتضمن قطعة المخزون؛ لم يتم تغيير أي بيانات.")

        # Reject replayed tokens and protect the never-reuse invoice number audit trail.
        audit_rows = db.execute("SELECT id,payload_json FROM audit_logs ORDER BY id").fetchall()
        for audit_row in audit_rows:
            audit = json_load(audit_row["payload_json"]) or {}
            full = audit.get("invoiceFullCancelSnapshot")
            if isinstance(full, dict) and (str(full.get("cancelToken") or "") == cancel_token or
                    str(full.get("invoiceNo") or "").strip().upper() == invoice_no):
                raise RuntimeError("يوجد سجل إلغاء شامل سابق بنفس رقم الفاتورة أو رمز العملية؛ لن نكرر الإلغاء.")
        if db.execute("SELECT id FROM audit_logs WHERE id=?", (audit_log_id,)).fetchone():
            raise RuntimeError("معرّف سجل تدقيق الإلغاء مستخدم بالفعل؛ أوقفنا العملية.")

        installment_rows = db.execute(
            "SELECT id,payload_json,sale_id FROM installments WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
            (sale_id, sale_id),
        ).fetchall()
        installment_ids = [int(row["id"]) for row in installment_rows]
        installment_set = set(installment_ids)
        if expected_installments != installment_ids:
            raise RuntimeError("أقساط الفاتورة الفعلية لا تطابق القائمة التي جهزتها الشاشة؛ لم يتم تغيير أي بيانات.")

        note_clauses = ["sale_id=?", "json_extract(payload_json,'$.saleId')=?"]
        note_params: list[Any] = [sale_id, sale_id]
        if installment_ids:
            marks = ",".join("?" for _ in installment_ids)
            note_clauses.extend([f"installment_id IN ({marks})", f"json_extract(payload_json,'$.installmentId') IN ({marks})"])
            note_params.extend(installment_ids)
            note_params.extend(installment_ids)
        note_rows = db.execute(
            f"SELECT id,payload_json FROM collection_notes WHERE {' OR '.join(note_clauses)} ORDER BY id", note_params
        ).fetchall()
        if expected_notes != [int(row["id"]) for row in note_rows]:
            raise RuntimeError("ملاحظات التحصيل ووعود السداد الفعلية لا تطابق القائمة المجهزة؛ أوقفنا الإلغاء.")

        guarantor_rows = db.execute(
            "SELECT id,payload_json FROM sale_guarantors WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
            (sale_id, sale_id),
        ).fetchall()
        if expected_guarantors != [int(row["id"]) for row in guarantor_rows]:
            raise RuntimeError("روابط الضامنين الفعلية لا تطابق القائمة المجهزة؛ أوقفنا الإلغاء.")

        direct_categories = {"مبيعات كاش", "مقدم قسط", "عكس مقدم بيع", "رد مقدم بيع", "مرتجع تحصيل", "استرداد عميل"}
        installment_categories = {"قسط شهري", "عكس تحصيل قسط"}
        receipt_categories = {"مبيعات كاش", "مقدم قسط", "قسط شهري"}
        reversal_categories = {"عكس تحصيل قسط", "عكس مقدم بيع", "رد مقدم بيع", "مرتجع تحصيل", "استرداد عميل", "مرتجع فاتورة"}
        all_tx_rows = db.execute("SELECT id,payload_json,sale_id,installment_id,purchase_id FROM transactions ORDER BY id").fetchall()
        direct_rows = []
        for row in all_tx_rows:
            tx = json_load(row["payload_json"]) or {}
            if tx.get("sourceKind", tx.get("source_kind")) in {"invoice_return_history", "invoice_return"}:
                continue
            category = str(tx.get("category") or "")
            try:
                ref_id = int(tx.get("refId") or 0)
                stable_sale = int(tx.get("saleId") or row["sale_id"] or 0)
                stable_installment = int(tx.get("installmentId") or row["installment_id"] or 0)
            except (TypeError, ValueError):
                ref_id = stable_sale = stable_installment = 0
            direct_sale = stable_sale == sale_id
            direct_installment = stable_installment in installment_set
            legacy_sale = category in direct_categories and ref_id == sale_id
            legacy_installment = category in installment_categories and ref_id in installment_set
            if direct_sale or direct_installment or legacy_sale or legacy_installment:
                direct_rows.append(row)

        # Always re-resolve legacy movements inside the same transaction, even when the UI reports none.
        verified_legacy: list[int] = []
        customer_row = db.execute("SELECT payload_json FROM customers WHERE id=?", (customer_id,)).fetchone()
        customer = json_load(customer_row["payload_json"]) if customer_row else None
        customer_name = str((customer or {}).get("name") or "").strip()
        if not customer_name:
            raise RuntimeError("لا يمكن تأكيد ملكية الحركات التاريخية دون اسم عميل محفوظ؛ أوقفنا الإلغاء.")
        matching_sales = []
        for row in db.execute("SELECT id,payload_json FROM sales ORDER BY id"):
            record = json_load(row["payload_json"]) or {}
            if str(record.get("invoiceNo") or "").strip().upper() == invoice_no and int(record.get("customerId") or 0) == customer_id:
                matching_sales.append(int(row["id"]))
        if matching_sales != [sale_id]:
            raise RuntimeError("رقم الفاتورة مكرر لنفس العميل؛ تعذر إسناد الحركات التاريخية بأمان.")
        allowed_legacy = receipt_categories | (reversal_categories - {"مرتجع فاتورة"})
        ambiguous = []
        for row in all_tx_rows:
            tx = json_load(row["payload_json"]) or {}
            if tx.get("sourceKind", tx.get("source_kind")) in {"invoice_return_history", "invoice_return"}:
                continue
            category = str(tx.get("category") or "")
            description = str(tx.get("description") or "")
            invoice_match = re.search(r"\b(INV-[A-Z0-9-]+)\b", description, re.I)
            if category not in allowed_legacy or not invoice_match or invoice_match.group(1).upper() != invoice_no:
                continue
            try:
                stable_sale = int(tx.get("saleId") or row["sale_id"] or 0)
                stable_installment = int(tx.get("installmentId") or row["installment_id"] or 0)
                stable_purchase = int(tx.get("purchaseId") or row["purchase_id"] or 0)
                ref_id = int(tx.get("refId") or 0)
            except (TypeError, ValueError):
                stable_sale = stable_installment = stable_purchase = ref_id = 0
            if stable_sale or stable_installment or stable_purchase:
                continue
            if ref_id and (ref_id == sale_id or ref_id in installment_set):
                continue
            if ref_id and (db.execute("SELECT id FROM sales WHERE id=?", (ref_id,)).fetchone() or
                           db.execute("SELECT id FROM installments WHERE id=?", (ref_id,)).fetchone()):
                ambiguous.append(int(row["id"]))
                continue
            named = re.search(r"(?:للعميل|العميل)\s*\(([^)]*)\)", description)
            if not named:
                ambiguous.append(int(row["id"]))
                continue
            if self._normalize_legacy_invoice_customer(named.group(1)) != self._normalize_legacy_invoice_customer(customer_name):
                continue
            if category in direct_categories:
                verified_legacy.append(int(row["id"]))
                continue
            if not installment_ids and str(sale.get("type") or "") == "installment":
                verified_legacy.append(int(row["id"]))
                continue
            number_match = re.search(r"(?:للقسط|القسط|قسط\s+شهري|قسط)\s*(?:رقم\s*)?[\(#]?\s*(\d+)\s*\)?", description, re.I)
            number = int(number_match.group(1)) if number_match else None
            matching = [json_load(item["payload_json"]) or {} for item in installment_rows
                        if int((json_load(item["payload_json"]) or {}).get("installmentNumber") or 0) == (number or -1)]
            if number and len(matching) == 1:
                verified_legacy.append(int(row["id"]))
            else:
                ambiguous.append(int(row["id"]))
        if ambiguous:
            raise RuntimeError(f"توجد {len(ambiguous)} حركة تاريخية غير قابلة للربط الآمن بهذه الفاتورة؛ أوقفنا الإلغاء دون تغيير أي بيانات.")
        verified_legacy = sorted(set(verified_legacy))
        if expected_legacy != verified_legacy:
            raise RuntimeError("الحركات التاريخية المثبتة داخل SQLite لا تطابق القائمة التي جهزتها الشاشة؛ أوقفنا الإلغاء.")

        by_id = {int(row["id"]): row for row in direct_rows}
        by_id.update({int(row["id"]): row for row in all_tx_rows if int(row["id"]) in set(verified_legacy)})
        transaction_rows = [by_id[key] for key in sorted(by_id)]
        if expected_transactions != [int(row["id"]) for row in transaction_rows]:
            raise RuntimeError("حركات الخزينة الفعلية لا تطابق القائمة التي جهزتها الشاشة؛ لم يتم تغيير أي بيانات.")
        for row in transaction_rows:
            tx = json_load(row["payload_json"]) or {}
            category = str(tx.get("category") or "")
            movement_type = str(tx.get("type") or tx.get("transactionType") or "")
            try:
                amount = float(tx.get("amount"))
            except (TypeError, ValueError):
                amount = -1
            if amount < 0 or not amount < float("inf"):
                raise RuntimeError(f"مبلغ الحركة {tx.get('code') or row['id']} غير صالح؛ أوقفنا الإلغاء الشامل.")
            if category in receipt_categories and movement_type != "قبض":
                raise RuntimeError(f"نوع حركة التحصيل {tx.get('code') or row['id']} غير متوافق مع تصنيفها؛ أوقفنا الإلغاء.")
            if category in reversal_categories and movement_type != "صرف":
                raise RuntimeError(f"نوع حركة العكس {tx.get('code') or row['id']} غير متوافق مع تصنيفها؛ أوقفنا الإلغاء.")
            if category not in receipt_categories and category not in reversal_categories:
                raise RuntimeError(f"توجد حركة غير مصنفة مرتبطة بالفاتورة ({tx.get('code') or row['id']})؛ لن نحذفها بالتخمين.")

        cancelled_at = str(plan.get("cancelledAt") or utc_now())
        # Financial child rows are privileged deletes; the ordinary repository API remains denied.
        for row in transaction_rows:
            self._journaled_authorized_financial_delete(db, "transactions", int(row["id"]))
        for row in note_rows:
            self._journaled_authorized_financial_delete(db, "collection_notes", int(row["id"]))
        for row in installment_rows:
            self._journaled_authorized_financial_delete(db, "installments", int(row["id"]))
        for row in guarantor_rows:
            self._journaled_authorized_financial_delete(db, "sale_guarantors", int(row["id"]))
        return {
            "saleId": sale_id, "invoiceNo": invoice_no,
            "deletedTransactions": len(transaction_rows), "deletedLegacyTransactions": len(verified_legacy),
            "deletedCollectionNotes": len(note_rows), "deletedInstallments": len(installment_rows),
            "deletedSaleGuarantors": len(guarantor_rows),
            "detachedCases": int(plan.get("detachedCaseCount") or 0),
            "detachedTraffic": int(plan.get("detachedTrafficCount") or 0),
            "auditLogId": audit_log_id, "cancelToken": cancel_token,
            "unitId": unit_id, "cancelledAt": cancelled_at,
        }

    def _execute_sale_financial_cascade(self, db: sqlite3.Connection, plan: dict) -> dict:
        """Narrow privileged path for invoice-owned financial dependents only.

        Generic repository DELETE operations continue to reject these stores. This
        method re-derives every relationship from SQLite while holding the same
        IMMEDIATE transaction as the parent invoice deletion.
        """
        if not isinstance(plan, dict) or plan.get("type") != "sale-invoice-delete-v1":
            raise TypeError("طلب الحذف المالي غير معروف؛ لم يتم تغيير أي بيانات.")
        sale_id = plan.get("saleId")
        if isinstance(sale_id, bool):
            raise TypeError("معرّف الفاتورة غير صالح في طلب الحذف المالي.")
        try:
            sale_id = int(sale_id)
        except (TypeError, ValueError):
            raise TypeError("معرّف الفاتورة غير صالح في طلب الحذف المالي.")
        if sale_id <= 0:
            raise TypeError("معرّف الفاتورة غير صالح في طلب الحذف المالي.")

        expected_installments = self._normalize_financial_cascade_ids(plan.get("installmentIds"), "الأقساط")
        expected_transactions = self._normalize_financial_cascade_ids(plan.get("transactionIds"), "حركات الخزنة")
        expected_notes = self._normalize_financial_cascade_ids(plan.get("collectionNoteIds"), "ملاحظات التحصيل")
        expected_sale_guarantors = self._normalize_financial_cascade_ids(plan.get("saleGuarantorIds"), "ضمانات الفاتورة")

        delete_unit = plan.get("deleteUnit") is True
        unit_id = plan.get("unitId") if delete_unit else None
        if unit_id is not None:
            if isinstance(unit_id, bool):
                raise TypeError("قطعة المخزون غير صالحة ضمن حذف الفاتورة.")
            try:
                unit_id = int(unit_id)
            except (TypeError, ValueError):
                raise TypeError("قطعة المخزون غير صالحة ضمن حذف الفاتورة.")
            if unit_id <= 0:
                raise TypeError("قطعة المخزون غير صالحة ضمن حذف الفاتورة.")

        sale_row = db.execute("SELECT payload_json FROM sales WHERE id=?", (sale_id,)).fetchone()
        sale = json_load(sale_row["payload_json"]) if sale_row else None
        if not isinstance(sale, dict) or int(sale.get("id") or 0) != sale_id:
            raise RuntimeError("الفاتورة غير موجودة داخل SQLite؛ لم يتم حذف أي سجل.")
        if unit_id is not None and int(sale.get("unitId") or 0) != unit_id:
            raise RuntimeError("قطعة المخزون المطلوب حذفها لا تطابق قطعة الفاتورة؛ أوقفنا الحذف لحماية المخزون.")

        installment_rows = db.execute(
            "SELECT id,payload_json,sale_id FROM installments WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
            (sale_id, sale_id),
        ).fetchall()
        installment_ids = [int(row["id"]) for row in installment_rows]
        installment_set = set(installment_ids)
        note_clauses = ["sale_id=?", "json_extract(payload_json,'$.saleId')=?"]
        note_params: list[Any] = [sale_id, sale_id]
        if installment_ids:
            marks = ",".join("?" for _ in installment_ids)
            note_clauses.extend([
                f"installment_id IN ({marks})",
                f"json_extract(payload_json,'$.installmentId') IN ({marks})",
            ])
            note_params.extend(installment_ids)
            note_params.extend(installment_ids)
        note_rows = db.execute(
            f"SELECT id,payload_json,sale_id,installment_id FROM collection_notes WHERE {' OR '.join(note_clauses)} ORDER BY id",
            note_params,
        ).fetchall()
        sale_guarantor_rows = db.execute(
            "SELECT id,payload_json,sale_id FROM sale_guarantors WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
            (sale_id, sale_id),
        ).fetchall()
        tx_clauses = ["sale_id=?", "json_extract(payload_json,'$.saleId')=?"]
        tx_params: list[Any] = [sale_id, sale_id]
        if installment_ids:
            marks = ",".join("?" for _ in installment_ids)
            tx_clauses.extend([
                f"installment_id IN ({marks})",
                f"json_extract(payload_json,'$.installmentId') IN ({marks})",
                f"(json_extract(payload_json,'$.category')='قسط شهري' AND CAST(json_extract(payload_json,'$.refId') AS INTEGER) IN ({marks}))",
            ])
            tx_params.extend(installment_ids)
            tx_params.extend(installment_ids)
            tx_params.extend(installment_ids)
        tx_clauses.append("(json_extract(payload_json,'$.category') IN ('مبيعات كاش','مقدم قسط') AND CAST(json_extract(payload_json,'$.refId') AS INTEGER)=?)")
        tx_params.append(sale_id)
        if unit_id is not None:
            tx_clauses.append("(json_extract(payload_json,'$.category')='شراء بضاعة' AND CAST(json_extract(payload_json,'$.refId') AS INTEGER)=?)")
            tx_params.append(unit_id)
        candidate_rows = db.execute(
            f"SELECT id,payload_json,sale_id,installment_id FROM transactions WHERE {' OR '.join(tx_clauses)} ORDER BY id",
            tx_params,
        ).fetchall()

        def as_int(value: Any) -> int | None:
            if value is None or isinstance(value, bool):
                return None
            try:
                return int(value)
            except (TypeError, ValueError):
                return None

        transaction_rows = []
        for row in candidate_rows:
            record = json_load(row["payload_json"]) or {}
            category = str(record.get("category") or "")
            ref_id = as_int(record.get("refId"))
            direct_sale = as_int(record.get("saleId") if record.get("saleId") is not None else row["sale_id"]) == sale_id
            direct_installment = as_int(record.get("installmentId") if record.get("installmentId") is not None else row["installment_id"]) in installment_set
            legacy_sale = category in {"مبيعات كاش", "مقدم قسط"} and ref_id == sale_id
            legacy_installment = category == "قسط شهري" and ref_id in installment_set
            direct_unit_cost = unit_id is not None and category == "شراء بضاعة" and ref_id == unit_id
            if direct_sale or direct_installment or legacy_sale or legacy_installment or direct_unit_cost:
                transaction_rows.append(row)

        def assert_exact(expected: list[int], actual: list[int], label: str) -> None:
            if sorted(expected) != sorted(actual):
                raise RuntimeError(f"تعذر حذف الفاتورة بأمان: سجلات {label} الفعلية لا تطابق السجلات التي جهزتها الشاشة. لم يتم تغيير أي بيانات.")

        assert_exact(expected_installments, installment_ids, "الأقساط")
        assert_exact(expected_notes, [int(row["id"]) for row in note_rows], "ملاحظات التحصيل")
        assert_exact(expected_transactions, [int(row["id"]) for row in transaction_rows], "حركات الخزنة")
        assert_exact(expected_sale_guarantors, [int(row["id"]) for row in sale_guarantor_rows], "ضمانات الفاتورة")

        # Order matters: transaction rows RESTRICT installment/sale deletion.
        for row in transaction_rows:
            self._journaled_authorized_financial_delete(db, "transactions", int(row["id"]))
        for row in note_rows:
            self._journaled_authorized_financial_delete(db, "collection_notes", int(row["id"]))
        for row in installment_rows:
            self._journaled_authorized_financial_delete(db, "installments", int(row["id"]))
        for row in sale_guarantor_rows:
            self._journaled_authorized_financial_delete(db, "sale_guarantors", int(row["id"]))
        return {
            "saleId": sale_id,
            "deletedTransactions": len(transaction_rows),
            "deletedCollectionNotes": len(note_rows),
            "deletedInstallments": len(installment_rows),
            "deletedSaleGuarantors": len(sale_guarantor_rows),
        }

    def _execute_unpaid_installment_reschedule(self, db: sqlite3.Connection, plan: dict) -> dict:
        """Narrow atomic path for rebuilding only unpaid installment rows of one sale."""
        if not isinstance(plan, dict) or plan.get("type") != "unpaid-installment-schedule-replacement-v1":
            raise TypeError("طلب إعادة جدولة الأقساط غير معروف؛ لم يتم تغيير أي بيانات.")
        sale_id = plan.get("saleId")
        if isinstance(sale_id, bool):
            raise TypeError("معرّف فاتورة غير صالح ضمن إعادة الجدولة.")
        try:
            sale_id = int(sale_id)
        except (TypeError, ValueError):
            raise TypeError("معرّف فاتورة غير صالح ضمن إعادة الجدولة.")
        if sale_id <= 0:
            raise TypeError("معرّف فاتورة غير صالح ضمن إعادة الجدولة.")
        sale_row = db.execute("SELECT payload_json FROM sales WHERE id=?", (sale_id,)).fetchone()
        sale = json_load(sale_row["payload_json"]) if sale_row else None
        if not isinstance(sale, dict):
            raise RuntimeError("فاتورة البيع لم تعد موجودة داخل SQLite؛ لم يتم تغيير أي بيانات.")
        if plan.get("expectedSaleRevision") is not None and int(sale.get("_cloudRevision") or 0) != int(plan.get("expectedSaleRevision") or 0):
            raise RuntimeError("تغيرت الفاتورة أثناء تجهيز إعادة الجدولة؛ أعد فتح شاشة التعديل. لم يتم تغيير أي بيانات.")

        def normalize_ids(value: Any, label: str) -> list[int]:
            if not isinstance(value, list):
                raise TypeError(f"قائمة {label} غير صالحة ضمن إعادة جدولة الأقساط.")
            ids: list[int] = []
            for raw in value:
                if isinstance(raw, bool):
                    raise TypeError(f"معرّف غير صالح ضمن {label} في إعادة جدولة الأقساط.")
                try:
                    record_id = int(raw)
                except (TypeError, ValueError):
                    raise TypeError(f"معرّف غير صالح ضمن {label} في إعادة جدولة الأقساط.")
                if record_id <= 0 or (isinstance(raw, float) and not raw.is_integer()):
                    raise TypeError(f"معرّف غير صالح ضمن {label} في إعادة جدولة الأقساط.")
                ids.append(record_id)
            if len(set(ids)) != len(ids):
                raise RuntimeError(f"يوجد معرّف مكرر ضمن {label} في إعادة جدولة الأقساط.")
            return sorted(ids)

        expected_ids = normalize_ids(plan.get("expectedInstallmentIds"), "الأقساط الأصلية")
        expected_row_revisions = {int(row.get("id")): int(row.get("_cloudRevision") or 0) for row in (plan.get("expectedInstallmentRows") or []) if isinstance(row, dict) and row.get("id") is not None}
        if expected_row_revisions and (len(expected_row_revisions) != len(expected_ids) or any(record_id not in expected_row_revisions for record_id in expected_ids)):
            raise RuntimeError("بيانات مراجعة الأقساط غير مكتملة؛ لم يتم تغيير أي بيانات.")
        delete_ids = normalize_ids(plan.get("deleteInstallmentIds"), "الأقساط المراد إعادة بنائها")
        actual_rows = db.execute(
            "SELECT id,payload_json FROM installments WHERE sale_id=? OR json_extract(payload_json,'$.saleId')=? ORDER BY id",
            (sale_id, sale_id),
        ).fetchall()
        actual_ids = sorted(int(row["id"]) for row in actual_rows)
        if actual_ids != expected_ids:
            raise RuntimeError("تغير جدول الأقساط منذ فتح شاشة التعديل؛ أعد فتح الفاتورة. لم يتم تغيير أي بيانات.")
        actual_by_id = {int(row["id"]): json_load(row["payload_json"]) or {} for row in actual_rows}
        for record_id in expected_ids:
            if expected_row_revisions and int(actual_by_id[record_id].get("_cloudRevision") or 0) != expected_row_revisions[record_id]:
                raise RuntimeError(f"تغير القسط رقم {record_id} منذ فتح شاشة التعديل؛ أعد فتح الفاتورة. لم يتم تغيير أي بيانات.")
        for record_id in delete_ids:
            row = actual_by_id.get(record_id)
            if not row or int(row.get("saleId") or 0) != sale_id:
                raise RuntimeError("يوجد قسط لا يتبع الفاتورة المحددة؛ أوقفنا إعادة الجدولة.")
            status = str(row.get("status") or row.get("paymentStatus") or "pending")
            if float(row.get("paidAmount") or 0) > 0 or status in {"paid", "partial"} or row.get("paidDate"):
                raise RuntimeError(f"لا يمكن إعادة بناء القسط رقم {row.get('installmentNumber') or record_id} لأنه يحمل تحصيلاً أو تاريخ سداد محفوظًا.")
            if status not in {"pending", "overdue"}:
                raise RuntimeError(f"حالة القسط رقم {row.get('installmentNumber') or record_id} غير متوقعة؛ لم يتم تغيير أي بيانات.")
        if not delete_ids:
            return {"saleId": sale_id, "deletedIds": []}

        delete_set = set(delete_ids)
        note_rows = db.execute("SELECT payload_json FROM collection_notes").fetchall()
        for note_row in note_rows:
            note = json_load(note_row["payload_json"]) or {}
            if int(note.get("installmentId") or note.get("installment_id") or 0) in delete_set:
                raise RuntimeError("لا يمكن إعادة بناء جدول الأقساط لأن بعض الأقساط المراد تغييرها تحتوي ملاحظات تحصيل مرتبطة. احتفظنا بها دون تغيير.")

        tx_rows = db.execute("SELECT payload_json FROM transactions").fetchall()
        invoice_no = str(sale.get("invoiceNo") or "")
        for record_id in delete_ids:
            row = actual_by_id[record_id]
            installment_number = int(row.get("installmentNumber") or 0)
            for tx_row in tx_rows:
                tx = json_load(tx_row["payload_json"]) or {}
                if str(tx.get("category") or "") != "قسط شهري":
                    continue
                direct = int(tx.get("refId") or 0) == record_id or int(tx.get("installmentId") or tx.get("installment_id") or 0) == record_id
                sale_linked = int(tx.get("saleId") or 0) == sale_id and int(tx.get("installmentNumber") or 0) == installment_number
                description = str(tx.get("description") or "")
                legacy = bool(invoice_no and installment_number and f"({installment_number})" in description and f"({invoice_no})" in description)
                if direct or sale_linked or legacy:
                    raise RuntimeError(f"يوجد سجل خزينة مرتبط بالقسط رقم {row.get('installmentNumber') or record_id}؛ لن نحذف أو نعيد بناء هذا القسط حفاظًا على التاريخ المالي.")

        # Domain-approved deletion only; journal each original record before removal.
        for record_id in delete_ids:
            self._journaled_authorized_financial_delete(db, "installments", record_id)
        return {"saleId": sale_id, "deletedIds": delete_ids}

    def _execute_treasury_reconciliation_cleanup(self, db: sqlite3.Connection, plan: dict) -> dict:
        """Atomically remove only verified treasury movements, retaining a full audit snapshot.

        This is the native Windows/EXE counterpart of the browser SQLite financial cascade.
        Ordinary DELETE operations on transactions remain denied; the privileged path
        re-checks invoice, customer, movement group and stable references in this transaction.
        """
        if not isinstance(plan, dict) or plan.get("type") != "treasury-reconciliation-cleanup-v1":
            raise TypeError("طلب تنظيف الخزينة غير معروف؛ لم يتم تغيير أي بيانات.")
        invoice_no = str(plan.get("invoiceNo") or "").strip().upper()
        customer_name = str(plan.get("customerName") or "").strip()
        issue_kind = str(plan.get("issueKind") or "").strip()
        allowed_kinds = {"orphan", "identity", "downpayment", "installment", "unmatched-installment"}
        if not re.fullmatch(r"INV-[A-Z0-9-]+", invoice_no) or not customer_name or issue_kind not in allowed_kinds:
            raise ValueError("بيانات حالة تنظيف الخزينة غير مكتملة أو غير صالحة.")
        expected_ids = self._normalize_financial_cascade_ids(plan.get("transactionIds"), "حركات تنظيف الخزينة")
        if not expected_ids:
            raise ValueError("لم يتم تحديد حركات مالية للتنظيف.")
        snapshots = plan.get("transactionSnapshots")
        if not isinstance(snapshots, list) or len(snapshots) != len(expected_ids):
            raise RuntimeError("نسخة الحركات المطلوبة للتدقيق غير مكتملة؛ أوقفنا التنظيف.")
        snapshot_by_id = {int(row.get("id") or 0): row for row in snapshots if isinstance(row, dict)}
        if len(snapshot_by_id) != len(expected_ids) or any(record_id not in snapshot_by_id for record_id in expected_ids):
            raise RuntimeError("معرّفات الحركات لا تطابق نسخها المرجعية؛ أوقفنا التنظيف.")

        receipt_categories = {"مبيعات كاش", "مقدم قسط", "قسط شهري"}
        reversal_categories = {"عكس تحصيل قسط", "عكس مقدم بيع", "رد مقدم بيع", "مرتجع تحصيل", "استرداد عميل"}
        allowed_categories = receipt_categories | reversal_categories
        id_marks = ",".join("?" for _ in expected_ids)
        selected_sql = db.execute(
            f"SELECT id,payload_json,sale_id,installment_id,purchase_id FROM transactions WHERE id IN ({id_marks}) ORDER BY id",
            expected_ids,
        ).fetchall()
        if len(selected_sql) != len(expected_ids):
            raise RuntimeError("إحدى حركات الخزينة لم تعد موجودة؛ أعد الفحص قبل التنظيف.")
        selected = [json_load(row["payload_json"]) or {} for row in selected_sql]

        def number(value: Any) -> int:
            try:
                return int(value or 0)
            except (TypeError, ValueError):
                return 0

        def invoice_from(description: Any) -> str:
            match = re.search(r"\b(INV-[A-Z0-9-]+)\b", str(description or ""), re.I)
            return match.group(1).upper() if match else ""

        def customer_from(description: Any) -> str:
            match = re.search(r"(?:للعميل|العميل)\s*\(([^)]*)\)", str(description or ""))
            return match.group(1).strip() if match else ""

        def installment_number_from(description: Any) -> int | None:
            match = re.search(r"(?:للقسط|القسط|قسط\s+شهري|قسط)\s*(?:رقم\s*)?[\(#]?\s*(\d+)\s*\)?", str(description or ""), re.I)
            return int(match.group(1)) if match else None

        def archived(row: dict) -> bool:
            return str(row.get("sourceKind") or row.get("source_kind") or "") in {"invoice_return_history", "invoice_return"}

        def validate_snapshot(current: dict, expected: dict, label: str) -> None:
            fields = (
                "amount", "category", "description", "code", "customerId", "refId", "saleId", "installmentId",
                "purchaseId", "paymentMethod", "reversedAt", "reversedByTransactionId", "reversalOfTransactionId",
                "_cloudUuid", "_cloudRevision",
            )
            for field in fields:
                if current.get(field) != expected.get(field):
                    raise RuntimeError(f"تغيرت بيانات الحركة {label} ({field}) بعد المعاينة؛ أوقفنا التنظيف. أعد فحص الخزينة.")
            current_type = str(current.get("type") or current.get("transactionType") or "")
            expected_type = str(expected.get("type") or expected.get("transactionType") or "")
            current_date = str(current.get("date") or current.get("occurredAt") or "")
            expected_date = str(expected.get("date") or expected.get("occurredAt") or "")
            current_source = str(current.get("sourceKind") or current.get("source_kind") or "")
            expected_source = str(expected.get("sourceKind") or expected.get("source_kind") or "")
            if (current_type, current_date, current_source) != (expected_type, expected_date, expected_source):
                raise RuntimeError(f"تغير نوع الحركة أو تاريخها أو مصدرها ({label}) بعد المعاينة؛ أوقفنا التنظيف.")

        def validate_movement(row: dict) -> None:
            category = str(row.get("category") or "")
            movement_type = str(row.get("type") or row.get("transactionType") or "")
            if category not in allowed_categories:
                raise RuntimeError(f"تصنيف الحركة {row.get('code') or row.get('id')} خارج نطاق تنظيف فواتير البيع.")
            if (category in receipt_categories and movement_type != "قبض") or (category in reversal_categories and movement_type != "صرف"):
                raise RuntimeError(f"نوع الحركة {row.get('code') or row.get('id')} لا يطابق تصنيفها؛ أوقفنا التنظيف.")
            try:
                amount = float(row.get("amount"))
            except (TypeError, ValueError):
                amount = -1
            if amount < 0 or not (amount < float("inf")):
                raise RuntimeError(f"مبلغ الحركة {row.get('code') or row.get('id')} غير صالح؛ أوقفنا التنظيف.")
            if archived(row) or category == "مرتجع فاتورة":
                raise RuntimeError(f"الحركة {row.get('code') or row.get('id')} تاريخ مرتجع محفوظ وليست حركة تشغيلية قابلة للتنظيف.")

        def rows_for_store(store: str) -> list[dict]:
            return [json_load(row["payload_json"]) or {} for row in db.execute(f"SELECT payload_json FROM {store} ORDER BY id").fetchall()]

        sales = rows_for_store("sales")
        installments = rows_for_store("installments")
        customers = {number(row.get("id")): str(row.get("name") or "") for row in rows_for_store("customers")}
        invoice_sales = [row for row in sales if str(row.get("invoiceNo") or "").strip().upper() == invoice_no]

        for movement in selected:
            movement_id = number(movement.get("id"))
            validate_snapshot(movement, snapshot_by_id[movement_id], str(movement.get("code") or movement_id))
            validate_movement(movement)
            if invoice_from(movement.get("description")) != invoice_no:
                raise RuntimeError(f"الحركة {movement.get('code') or movement_id} لا تحمل رقم الفاتورة المحددة.")
            named_customer = customer_from(movement.get("description"))
            if not named_customer or self._normalize_legacy_invoice_customer(named_customer) != self._normalize_legacy_invoice_customer(customer_name):
                raise RuntimeError(f"اسم العميل في الحركة {movement.get('code') or movement_id} لا يطابق العميل المختار.")
            if number(movement.get("purchaseId") or selected_sql[expected_ids.index(movement_id)]["purchase_id"]):
                raise RuntimeError(f"الحركة {movement.get('code') or movement_id} مرتبطة بمشتريات؛ لا يمكن تنظيفها كحركة فاتورة بيع.")

        if issue_kind == "orphan":
            if invoice_sales:
                raise RuntimeError("الفاتورة موجودة حاليًا؛ لا يمكن اعتبار حركاتها يتيمة.")
            all_transactions = rows_for_store("transactions")
            group = []
            for movement in all_transactions:
                if archived(movement) or str(movement.get("category") or "") not in allowed_categories or invoice_from(movement.get("description")) != invoice_no:
                    continue
                named = customer_from(movement.get("description"))
                if not named:
                    raise RuntimeError("توجد حركة بنفس رقم الفاتورة دون اسم عميل واضح؛ أوقفنا تنظيف المجموعة بالكامل.")
                if self._normalize_legacy_invoice_customer(named) == self._normalize_legacy_invoice_customer(customer_name):
                    group.append(number(movement.get("id")))
            if sorted(group) != expected_ids:
                raise RuntimeError("مجموعة حركات هذه الفاتورة تغيرت أو بها سندات لم تظهر في المعاينة؛ أعد فحص الخزينة.")
            for movement in selected:
                sale_id = number(movement.get("saleId"))
                installment_id = number(movement.get("installmentId"))
                purchase_id = number(movement.get("purchaseId"))
                ref_id = number(movement.get("refId"))
                if sale_id or installment_id or purchase_id:
                    raise RuntimeError(f"الحركة {movement.get('code') or movement.get('id')} مرتبطة بمعرّف داخلي؛ أوقفنا التنظيف.")
                if ref_id and (db.execute("SELECT 1 FROM sales WHERE id=?", (ref_id,)).fetchone() or db.execute("SELECT 1 FROM installments WHERE id=?", (ref_id,)).fetchone()):
                    raise RuntimeError(f"مرجع الحركة {movement.get('code') or movement.get('id')} يشير إلى سجل حالي؛ أوقفنا التنظيف.")
        else:
            if len(invoice_sales) != 1:
                raise RuntimeError("لا توجد فاتورة حالية واحدة محددة بهذا الرقم؛ أوقفنا التنظيف.")
            sale = invoice_sales[0]
            sale_id = number(sale.get("id"))
            current_customer = customers.get(number(sale.get("customerId")), "").strip()
            if not current_customer:
                raise RuntimeError("بيانات العميل الحالي للفاتورة غير متاحة؛ أوقفنا التنظيف.")
            identity_conflict = self._normalize_legacy_invoice_customer(current_customer) != self._normalize_legacy_invoice_customer(customer_name)
            if issue_kind == "identity" and not identity_conflict:
                raise RuntimeError("لا يوجد تعارض هوية مؤكد بين السند والفاتورة الحالية.")
            if issue_kind != "identity" and identity_conflict:
                raise RuntimeError("العميل في الحركة لا يطابق العميل الحالي للفاتورة؛ أوقفنا التنظيف.")
            if plan.get("saleId") is not None and number(plan.get("saleId")) != sale_id:
                raise RuntimeError("تغير معرّف الفاتورة الحالية منذ المعاينة؛ أوقفنا التنظيف.")
            installment_by_id = {number(row.get("id")): row for row in installments}
            for movement in selected:
                linked_sale = number(movement.get("saleId"))
                linked_installment = number(movement.get("installmentId"))
                ref_id = number(movement.get("refId"))
                if linked_sale and linked_sale != sale_id:
                    raise RuntimeError(f"الحركة {movement.get('code') or movement.get('id')} مرتبطة بفاتورة أخرى؛ أوقفنا التنظيف.")
                if linked_installment:
                    related = installment_by_id.get(linked_installment)
                    if not related or number(related.get("saleId")) != sale_id:
                        raise RuntimeError(f"الحركة {movement.get('code') or movement.get('id')} مرتبطة بقسط غير تابع للفاتورة المحددة.")
                if ref_id:
                    ref_sale = next((row for row in sales if number(row.get("id")) == ref_id), None)
                    ref_installment = installment_by_id.get(ref_id)
                    if (ref_sale and number(ref_sale.get("id")) != sale_id) or (ref_installment and number(ref_installment.get("saleId")) != sale_id):
                        raise RuntimeError(f"مرجع الحركة {movement.get('code') or movement.get('id')} يشير إلى فاتورة أو قسط آخر.")
                    if not ref_sale and not ref_installment and not linked_sale and not linked_installment:
                        raise RuntimeError(f"مرجع الحركة {movement.get('code') or movement.get('id')} غير قابل للتحقق.")
            if issue_kind == "downpayment":
                if any(row.get("category") not in {"مقدم قسط", "مبيعات كاش"} or str(row.get("type") or row.get("transactionType") or "") != "قبض" for row in selected):
                    raise RuntimeError("تنظيف فرق مقدم البيع يقتصر على سندات قبض المقدم المحددة.")
                sale_amount = (float(sale.get("salePrice") or 0) if str(sale.get("type") or "") == "cash" else float(sale.get("downpayment") or 0))
                try: expected_net = float(plan.get("expectedNetAmount"))
                except (TypeError, ValueError): expected_net = float("nan")
                if not expected_net < float("inf") or expected_net != expected_net:
                    raise RuntimeError("صافي المقدم المتوقع غير محدد في طلب التنظيف؛ أعد الفحص.")
                all_transactions = rows_for_store("transactions")
                def related_downpayment(row: dict) -> bool:
                    if archived(row) or row.get("category") not in {"مقدم قسط", "مبيعات كاش", "عكس مقدم بيع", "رد مقدم بيع", "مرتجع تحصيل", "استرداد عميل"} or number(row.get("purchaseId")):
                        return False
                    linked_sale_id = number(row.get("saleId")); linked_installment_id = number(row.get("installmentId")); ref_id = number(row.get("refId"))
                    ref_sale = next((item for item in sales if number(item.get("id")) == ref_id), None) if ref_id else None
                    ref_installment = next((item for item in installments if number(item.get("id")) == ref_id), None) if ref_id else None
                    if linked_sale_id and linked_sale_id != sale_id: return False
                    if linked_installment_id:
                        linked = next((item for item in installments if number(item.get("id")) == linked_installment_id), None)
                        if not linked or number(linked.get("saleId")) != sale_id: return False
                    if ref_sale and number(ref_sale.get("id")) != sale_id: return False
                    if ref_installment and number(ref_installment.get("saleId")) != sale_id: return False
                    if ref_id and not ref_sale and not ref_installment and not linked_sale_id and not linked_installment_id: return False
                    stable = linked_sale_id == sale_id or (ref_sale and number(ref_sale.get("id")) == sale_id) or (ref_installment and number(ref_installment.get("saleId")) == sale_id) or bool(linked_installment_id and any(number(item.get("id")) == linked_installment_id and number(item.get("saleId")) == sale_id for item in installments))
                    described = customer_from(row.get("description"))
                    legacy = invoice_from(row.get("description")) == invoice_no and (not described or self._normalize_legacy_invoice_customer(described) == self._normalize_legacy_invoice_customer(customer_name))
                    return bool(stable or legacy)
                matched = [row for row in all_transactions if related_downpayment(row)]
                for movement in matched:
                    category = str(movement.get("category") or "")
                    movement_type = str(movement.get("type") or movement.get("transactionType") or "")
                    try: movement_amount = float(movement.get("amount"))
                    except (TypeError, ValueError): movement_amount = -1
                    if (category in {"مقدم قسط", "مبيعات كاش"} and movement_type != "قبض") or (category in {"عكس مقدم بيع", "رد مقدم بيع", "مرتجع تحصيل", "استرداد عميل"} and movement_type != "صرف") or movement_amount < 0 or not movement_amount < float("inf"):
                        raise RuntimeError(f"نوع أو مبلغ حركة المقدم {movement.get('code') or movement.get('id')} غير صالح؛ أوقفنا التنظيف.")
                actual_net = sum((float(row.get("amount") or 0) if str(row.get("type") or row.get("transactionType") or "") == "قبض" else -float(row.get("amount") or 0)) for row in matched)
                if abs(actual_net - expected_net) > 0.009:
                    raise RuntimeError("صافي المقدم تغير بعد المعاينة؛ أعد فحص الخزينة.")
                removal = sum(float(row.get("amount") or 0) for row in selected)
                if actual_net <= sale_amount + 0.009 or actual_net - removal < sale_amount - 0.009:
                    raise RuntimeError("الحركات المحددة لا تمثل زيادة مؤكدة فوق مقدم الفاتورة؛ أوقفنا التنظيف لحماية الرصيد.")
            if issue_kind in {"installment", "unmatched-installment"}:
                if any(row.get("category") != "قسط شهري" or str(row.get("type") or row.get("transactionType") or "") != "قبض" for row in selected):
                    raise RuntimeError("تنظيف فرق القسط يقتصر على سندات تحصيل الأقساط الشهرية.")
                numbers = {installment_number_from(row.get("description")) for row in selected}
                if len(numbers) != 1 or None in numbers or next(iter(numbers)) <= 0:
                    raise RuntimeError("رقم القسط غير محدد بصورة موحدة في السندات المختارة.")
                installment_number = next(iter(numbers))
                matching = [row for row in installments if number(row.get("saleId")) == sale_id and number(row.get("installmentNumber")) == installment_number]
                if issue_kind == "installment":
                    if len(matching) != 1 or (plan.get("installmentId") is not None and number(matching[0].get("id")) != number(plan.get("installmentId"))):
                        raise RuntimeError("القسط المستهدف غير موجود أو تغير ارتباطه؛ أوقفنا التنظيف.")
                    target = matching[0]
                    expected = plan.get("expectedInstallment")
                    if not isinstance(expected, dict) or number(expected.get("id")) != number(target.get("id")) or number(expected.get("saleId")) != number(target.get("saleId")) or number(expected.get("installmentNumber")) != number(target.get("installmentNumber")) or abs(float(expected.get("amount") or 0) - float(target.get("amount") or 0)) > 0.009 or abs(float(expected.get("paidAmount") or 0) - float(target.get("paidAmount") or 0)) > 0.009 or number(expected.get("customerId")) != number(target.get("customerId")) or str(expected.get("status") or "") != str(target.get("status") or "") or number(expected.get("_cloudRevision")) != number(target.get("_cloudRevision")):
                        raise RuntimeError("بيانات القسط تغيرت بعد المعاينة؛ أعد فحص الخزينة.")
                    try: expected_net = float(plan.get("expectedNetAmount"))
                    except (TypeError, ValueError): expected_net = float("nan")
                    if not expected_net < float("inf") or expected_net != expected_net:
                        raise RuntimeError("صافي تحصيل القسط المتوقع غير محدد؛ أعد الفحص.")
                    recorded = max(0.0, float(target.get("paidAmount") or 0))
                    all_transactions = rows_for_store("transactions")
                    related = []
                    for movement in all_transactions:
                        if archived(movement) or movement.get("category") not in {"قسط شهري", "عكس تحصيل قسط"} or number(movement.get("purchaseId")):
                            continue
                        direct = number(movement.get("refId")) == number(target.get("id")) or number(movement.get("installmentId")) == number(target.get("id"))
                        sale_linked = number(movement.get("saleId")) == sale_id and installment_number_from(movement.get("description")) == installment_number
                        described = customer_from(movement.get("description"))
                        legacy = invoice_from(movement.get("description")) == invoice_no and installment_number_from(movement.get("description")) == installment_number and (not described or self._normalize_legacy_invoice_customer(described) == self._normalize_legacy_invoice_customer(customer_name))
                        if direct or sale_linked or legacy: related.append(movement)
                    for movement in related:
                        category = str(movement.get("category") or "")
                        movement_type = str(movement.get("type") or movement.get("transactionType") or "")
                        try: movement_amount = float(movement.get("amount"))
                        except (TypeError, ValueError): movement_amount = -1
                        if (category == "قسط شهري" and movement_type != "قبض") or (category == "عكس تحصيل قسط" and movement_type != "صرف") or movement_amount < 0 or not movement_amount < float("inf"):
                            raise RuntimeError(f"نوع أو مبلغ حركة القسط {movement.get('code') or movement.get('id')} غير صالح؛ أوقفنا التنظيف.")
                    actual_net = sum((float(row.get("amount") or 0) if str(row.get("type") or row.get("transactionType") or "") == "قبض" else -float(row.get("amount") or 0)) for row in related)
                    if abs(actual_net - expected_net) > 0.009:
                        raise RuntimeError("صافي تحصيل القسط تغير بعد المعاينة؛ أعد فحص الخزينة.")
                    removal = sum(float(row.get("amount") or 0) for row in selected)
                    if actual_net <= recorded + 0.009 or actual_net - removal < recorded - 0.009:
                        raise RuntimeError("الحركات المحددة لا تمثل تحصيلًا زائدًا مؤكدًا عن المسدد بالقسط؛ أوقفنا التنظيف.")
                elif matching:
                    raise RuntimeError("ظهر قسط مطابق بعد المعاينة؛ أوقفنا التنظيف.")

        # The explicit finance cascade journals each full before-image before DELETE.
        for movement_id in expected_ids:
            self._journaled_authorized_financial_delete(db, "transactions", movement_id)
        return {"deletedTransactions": len(expected_ids), "issueKind": issue_kind, "invoiceNo": invoice_no, "customerName": customer_name}

    def _commit_batch(self, db: sqlite3.Connection, payload: dict) -> dict:
        writes = payload.get("writes") or []
        if not isinstance(writes, list): raise TypeError("قائمة الكتابات غير صالحة.")
        normalized = [self._validate_write(x, i) for i, x in enumerate(writes)]
        outbox = payload.get("outbox") or {}
        changes = outbox.get("changes") or []
        financial_cascade = payload.get("financialCascade")
        installment_reschedule = payload.get("installmentReschedule")
        installment_collection = payload.get("installmentCollection")
        if not isinstance(changes, list): raise TypeError("تغييرات طابور المزامنة غير صالحة.")
        return self._transaction(db, "readwrite", lambda: self._commit_batch_inner(db, normalized, changes, outbox, financial_cascade, installment_reschedule, installment_collection))

    def _journaled_execute_one(self, db: sqlite3.Connection, item: dict) -> Any:
        """Execute one business write and append its before/after JSON in this transaction."""
        store = str(item.get("store") or "")
        method = str(item.get("method") or "")
        if method not in {"add", "put", "delete", "clear"} or store in {
            "cloud_meta", "cloud_outbox", "backup_snapshots", "file_handles"
        }:
            return self._execute_one(db, item)
        self._assert_store(db, store)
        columns = {str(row[1]) for row in db.execute(f"PRAGMA table_info({store})")}
        if "payload_json" not in columns:
            return self._execute_one(db, item)
        captured_before = []
        if method == "clear":
            captured_before = [(row["id"], json_load(row["payload_json"])) for row in db.execute(f"SELECT id,payload_json FROM {store} ORDER BY id")]
        elif method == "delete":
            before = db.execute(f"SELECT id,payload_json FROM {store} WHERE id=?", (item.get("key"),)).fetchone()
            if before:
                captured_before = [(before["id"], json_load(before["payload_json"]))]
        elif method == "put":
            value = item.get("value") or {}
            record_id = value.get("id") if isinstance(value, dict) else None
            if record_id is not None:
                before = db.execute(f"SELECT id,payload_json FROM {store} WHERE id=?", (record_id,)).fetchone()
                if before:
                    captured_before = [(before["id"], json_load(before["payload_json"]))]
        result = self._execute_one(db, item)
        now = utc_now()
        if method in {"add", "put"}:
            record_id = result if result is not None else ((item.get("value") or {}).get("id") if isinstance(item.get("value"), dict) else None)
            after_row = db.execute(f"SELECT id,payload_json FROM {store} WHERE id=?", (record_id,)).fetchone() if record_id is not None else None
            after = json_load(after_row["payload_json"]) if after_row else None
            before = captured_before[0][1] if captured_before else None
            db.execute("INSERT INTO bakry_local_change_journal(created_at,store_name,operation,record_id,before_json,after_json) VALUES(?,?,?,?,?,?)",
                       (now, store, method, str(record_id or ""), json_dump(before) if before is not None else None, json_dump(after) if after is not None else None))
        elif method == "delete":
            for record_id, before in captured_before:
                db.execute("INSERT INTO bakry_local_change_journal(created_at,store_name,operation,record_id,before_json,after_json) VALUES(?,?,?,?,?,NULL)",
                           (now, store, "delete", str(record_id), json_dump(before)))
        elif method == "clear":
            for record_id, before in captured_before:
                db.execute("INSERT INTO bakry_local_change_journal(created_at,store_name,operation,record_id,before_json,after_json) VALUES(?,?,?,?,?,NULL)",
                           (now, store, "delete", str(record_id), json_dump(before)))
        return result

    def _validate_installment_collection_bundle(self, db: sqlite3.Connection, plan: dict | None, writes: list) -> None:
        if plan is None:
            return
        if not isinstance(plan, dict) or plan.get("type") != "installment-collection-v1":
            raise TypeError("نوع عملية تحصيل الأقساط غير مدعوم.")
        operation_id = str(plan.get("operationId") or "").strip()
        raw_ids = plan.get("installmentIds")
        if not operation_id or len(operation_id) > 120 or not isinstance(raw_ids, list) or not raw_ids:
            raise ValueError("معرف عملية التحصيل أو قائمة الأقساط غير صالحة.")
        try:
            installment_ids = [int(value) for value in raw_ids]
        except (TypeError, ValueError):
            raise ValueError("قائمة الأقساط تحتوي على معرف غير صالح.")
        if any(value <= 0 for value in installment_ids) or len(set(installment_ids)) != len(installment_ids):
            raise ValueError("قائمة الأقساط غير صالحة أو تحتوي على قسط مكرر.")
        duplicate = db.execute("SELECT id FROM transactions WHERE json_extract(payload_json,'$.collectionOperationId')=? LIMIT 1", (operation_id,)).fetchone()
        if duplicate:
            raise RuntimeError("سبق اعتماد عملية التحصيل هذه؛ منعنا تسجيل الإيصالات مرة أخرى.")
        receipt_writes = [item for item in writes if item.get("store") == "transactions" and item.get("method") == "add" and str((item.get("value") or {}).get("collectionOperationId") or "") == operation_id]
        if not receipt_writes or len(receipt_writes) > 50 or len(receipt_writes) != len(installment_ids):
            raise ValueError("يجب وجود إيصال واحد فقط لكل قسط محدد في عملية التحصيل.")
        for installment_id in installment_ids:
            before_row = db.execute("SELECT payload_json FROM installments WHERE id=?", (installment_id,)).fetchone()
            if not before_row:
                raise RuntimeError(f"القسط رقم {installment_id} غير موجود في SQLite.")
            before = json_load(before_row[0]) or {}
            update = next((item for item in writes if item.get("store") == "installments" and item.get("method") == "put" and int((item.get("value") or {}).get("id") or 0) == installment_id), None)
            if not update:
                raise RuntimeError(f"تحديث القسط {installment_id} غير موجود ضمن نفس معاملة التحصيل.")
            after = update.get("value") or {}
            if int(before.get("saleId") or 0) <= 0 or int(after.get("saleId") or 0) != int(before.get("saleId") or 0):
                raise RuntimeError(f"لا يجوز نقل القسط {installment_id} إلى عقد مختلف أثناء التحصيل.")
            if before.get("customerId") is not None and after.get("customerId") is not None and int(before.get("customerId") or 0) != int(after.get("customerId") or 0):
                raise RuntimeError(f"لا يجوز تغيير هوية عميل القسط {installment_id} أثناء التحصيل.")
            try:
                amount = float(after.get("amount"))
                old_paid_value = before.get("paidAmount")
                old_paid = max(0.0, float(before.get("amount") if old_paid_value is None and before.get("status") == "paid" else (old_paid_value or 0)))
                new_paid = max(0.0, float(after.get("paidAmount") or 0))
            except (TypeError, ValueError):
                raise ValueError(f"بيانات القسط {installment_id} غير رقمية.")
            if not all(math.isfinite(value) for value in (amount, old_paid, new_paid)) or amount < 0 or old_paid < 0 or new_paid > amount + 0.009 or new_paid <= old_paid + 0.009:
                raise RuntimeError(f"قيمة القسط {installment_id} غير صالحة أو تم تجاوز المتبقي عليه.")
            receipts = [item.get("value") or {} for item in receipt_writes if int(((item.get("value") or {}).get("installmentId") or (item.get("value") or {}).get("refId") or 0)) == installment_id]
            if len(receipts) != 1:
                raise RuntimeError(f"يجب أن يحمل القسط {installment_id} إيصال تحصيل واحدًا فقط داخل العملية.")
            sale_row = db.execute("SELECT payload_json FROM sales WHERE id=?", (int(after.get("saleId") or 0),)).fetchone()
            if not sale_row:
                raise RuntimeError(f"عقد القسط {installment_id} غير موجود في SQLite.")
            linked_sale = json_load(sale_row[0]) or {}
            linked_customer_id = int(linked_sale.get("customerId") or 0)
            if int(before.get("customerId") or linked_customer_id) != linked_customer_id or int(after.get("customerId") or linked_customer_id) != linked_customer_id:
                raise RuntimeError(f"هوية القسط {installment_id} لا تطابق العميل المرتبط بعقد SQLite.")
            receipt_total = 0.0
            for tx in receipts:
                if str(tx.get("category") or "") != "قسط شهري" or str(tx.get("type") or tx.get("transactionType") or "") != "قبض" or str(tx.get("collectionOperationId") or "") != operation_id:
                    raise RuntimeError("إيصال عملية التحصيل غير مرتبط بالقسط أو ليس حركة قبض قسط صحيحة.")
                value = float(tx.get("amount") or 0)
                if value <= 0 or not value < float("inf"):
                    raise ValueError("قيمة إيصال التحصيل يجب أن تكون موجبة وصحيحة.")
                receipt_total += value
                if int(tx.get("saleId") or 0) != int(after.get("saleId") or 0) or int(tx.get("customerId") or 0) != linked_customer_id:
                    raise RuntimeError(f"إيصال القسط {installment_id} لا يطابق معرف العقد والعميل المرتبطين به.")
            if not receipts or abs(receipt_total - (new_paid - old_paid)) > 0.009:
                raise RuntimeError(f"إجمالي إيصالات القسط {installment_id} لا يساوي الزيادة الفعلية في المسدد؛ تم إلغاء المعاملة بالكامل.")
        if any(int((item.get("value") or {}).get("installmentId") or (item.get("value") or {}).get("refId") or 0) not in installment_ids for item in receipt_writes):
            raise RuntimeError("تحتوي عملية التحصيل على إيصال لقسط غير محدد ضمن نفس العملية.")

    def _commit_batch_inner(self, db: sqlite3.Connection, writes: list, changes: list, outbox: dict, financial_cascade: dict | None = None, installment_reschedule: dict | None = None, installment_collection: dict | None = None) -> dict:
        self._validate_installment_collection_bundle(db, installment_collection, writes)
        cascade_result = None
        full_cancel_deletes: dict[str, set[int]] = {}
        if financial_cascade is not None:
            cascade_type = financial_cascade.get("type") if isinstance(financial_cascade, dict) else None
            if cascade_type == "sale-invoice-return-v1":
                cascade_result = self._execute_sale_invoice_return(db, financial_cascade)
            elif cascade_type == "sale-invoice-delete-v1":
                cascade_result = self._execute_sale_financial_cascade(db, financial_cascade)
            elif cascade_type == "sale-invoice-full-cancel-v1":
                self._validate_sale_invoice_full_cancel_bundle_writes(db, writes, financial_cascade)
                cascade_result = self._execute_sale_invoice_full_cancel(db, financial_cascade)
                full_cancel_deletes = {
                    "transactions": set(self._normalize_financial_cascade_ids(financial_cascade.get("transactionIds"), "حركات الإلغاء الشامل")),
                    "collection_notes": set(self._normalize_financial_cascade_ids(financial_cascade.get("collectionNoteIds"), "ملاحظات الإلغاء الشامل")),
                    "installments": set(self._normalize_financial_cascade_ids(financial_cascade.get("installmentIds"), "أقساط الإلغاء الشامل")),
                    "sale_guarantors": set(self._normalize_financial_cascade_ids(financial_cascade.get("saleGuarantorIds"), "روابط الضامنين")),
                }
            elif cascade_type == "treasury-reconciliation-cleanup-v1":
                cascade_result = self._execute_treasury_reconciliation_cleanup(db, financial_cascade)
            else:
                raise TypeError("نوع العملية المالية غير مدعوم في محرك SQLite الأصلي؛ لم يتم تغيير أي بيانات.")
        schedule_result = self._execute_unpaid_installment_reschedule(db, installment_reschedule) if installment_reschedule is not None else None
        authorized_schedule_deletes = set(schedule_result.get("deletedIds", [])) if schedule_result else set()
        requested_schedule_deletes = sorted(int(item.get("key")) for item in writes if item.get("store") == "installments" and item.get("method") == "delete")
        if authorized_schedule_deletes and requested_schedule_deletes != sorted(authorized_schedule_deletes):
            raise RuntimeError("قائمة حذف الأقساط لا تطابق خطة إعادة الجدولة المعتمدة؛ تم التراجع عن العملية.")
        for item in writes:
            item_store = str(item.get("store") or "")
            item_key = item.get("key")
            if item_store == "installments" and item.get("method") == "delete" and int(item_key) in authorized_schedule_deletes:
                continue
            if item.get("method") == "delete" and item_store in full_cancel_deletes and int(item_key) in full_cancel_deletes[item_store]:
                # The full-cancel cascade already performed and journaled this protected delete.
                continue
            self._journaled_execute_one(db, item)
        if changes:
            pending = self._system_execute(db, "cloud_outbox", {"method": "getAll"}) if outbox.get("coalesce") is not False else []
            owner = outbox.get("owner") or {}
            in_flight = set(map(str, outbox.get("inFlightOperationUuids") or []))
            now = str(outbox.get("now") or utc_now())
            for change in changes:
                store, row, action = str(change.get("store") or ""), change.get("row"), change.get("action")
                if not isinstance(row, dict) or action not in ("put", "delete") or not change.get("operationUuid"):
                    raise ValueError("أحد تغييرات طابور المزامنة غير صالح.")
                self._assert_store(db, store)
                record_uuid = str(row.get("_cloudUuid") or "")
                if not record_uuid: raise ValueError("سجل المزامنة لا يحتوي على UUID ثابت.")
                same = [x for x in pending if x.get("store_name") == store and x.get("record_uuid") == record_uuid]
                same_owner = lambda x: bool(owner.get("tenant_id") and x.get("tenant_id") == owner.get("tenant_id") and x.get("device_id") == owner.get("device_id") and x.get("device_mode") == owner.get("device_mode"))
                existing = next((x for x in same if same_owner(x) and str(x.get("operation_uuid")) not in in_flight), None)
                sending = next((x for x in same if same_owner(x) and str(x.get("operation_uuid")) in in_flight), None)
                clean = dict(row); clean.pop("_cloudUuid", None); clean.pop("_cloudRevision", None)
                opid = existing.get("operation_uuid") if existing else change["operationUuid"]
                base = existing.get("base_revision") if existing else (int(sending.get("base_revision", 0)) + 1 if sending else int(row.get("_cloudRevision") or 0))
                created = existing.get("created_at") if existing else now
                item = {"operation_uuid": opid, "record_uuid": record_uuid, "store_name": store, "action": action, "base_revision": base, "created_at": created,
                        **owner, "record_id": int(row.get("id") or 0), **({"record_data": clean} if action == "put" else {"record_snapshot": clean})}
                self._system_execute(db, "cloud_outbox", {"method": "put", "value": item})
                pending.append(item)
        result = {"writes": len(writes), "outbox": len(changes)}
        if cascade_result is not None:
            result["financialCascade"] = cascade_result
        if schedule_result is not None:
            result["installmentReschedule"] = schedule_result
        return result


    def _clear_audit_logs(self, db: sqlite3.Connection, payload: dict) -> dict:
        """Explicitly empty only audit_logs after the UI's local admin confirmation."""
        if payload.get("adminConfirmed") is not True:
            raise PermissionError("يلزم تأكيد مدير النظام قبل مسح سجل العمليات.")
        table = self._assert_store(db, "audit_logs")
        def clear_only_audit():
            count = int(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
            self._journaled_execute_one(db, {"store": table, "method": "clear"})
            return {"cleared": True, "deletedCount": count, "store": "audit_logs"}
        return self._transaction(db, "readwrite", clear_only_audit)

    def _clear_operational_data(self, db: sqlite3.Connection, payload: dict) -> bool:
        stores = list(dict.fromkeys(payload.get("storesToClear") or []))
        for name in stores:
            self._assert_store(db, name)
            if name not in {r[0] for r in db.execute("SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active'")} and name != "backup_snapshots":
                raise ValueError(f"لا يسمح بتنظيف مخزن {name} من هذه الواجهة.")
        if payload.get("outboxStore", "cloud_outbox") != "cloud_outbox" or payload.get("metaStore", "cloud_meta") != "cloud_meta": raise ValueError("أسماء مخازن النظام غير صالحة.")
        # Child-first topological ordering derived from PRAGMA foreign_key_list.
        selected = set(stores); deps = {n: set() for n in stores}; incoming = {n: 0 for n in stores}; order_index = {n: i for i,n in enumerate(stores)}
        for child in stores:
            for fk in db.execute(f"PRAGMA foreign_key_list({child})"):
                parent = str(fk[2])
                if parent in selected and parent != child and parent not in deps[child]: deps[child].add(parent); incoming[parent] += 1
        ready = [n for n in stores if incoming[n] == 0]; result = []
        while ready:
            ready.sort(key=lambda x: order_index[x]); child = ready.pop(0); result.append(child)
            for parent in deps[child]:
                incoming[parent] -= 1
                if incoming[parent] == 0: ready.append(parent)
        if len(result) != len(stores): raise RuntimeError("تعذر ترتيب تنظيف جداول SQLite بسبب علاقة مرجعية دائرية.")
        def task():
            db.execute("PRAGMA defer_foreign_keys=ON")
            for name in result: self._journaled_execute_one(db, {"store": name, "method": "clear"})
            keep_outbox = set(map(str, payload.get("preserveOutboxStoreNames") or []))
            for row in self._system_execute(db, "cloud_outbox", {"method": "getAll"}):
                if str(row.get("store_name") or "") not in keep_outbox: self._system_execute(db, "cloud_outbox", {"method": "delete", "key": row.get("operation_uuid")})
            keep_meta = set(map(str, payload.get("preserveMetaKeys") or []))
            for row in self._system_execute(db, "cloud_meta", {"method": "getAll"}):
                if str(row.get("key") or "") not in keep_meta: self._system_execute(db, "cloud_meta", {"method": "delete", "key": row.get("key")})
            for update in payload.get("metaUpdates") or []:
                self._system_execute(db, "cloud_meta", {"method": "put", "value": {"key": update["key"], "value": update.get("value")}})
            return True
        return self._transaction(db, "readwrite", task)

    def _acknowledge_outbox(self, db: sqlite3.Connection, operations: list, conflict_map: dict) -> dict:
        accepted = [x for x in operations if isinstance(x, dict) and isinstance(x.get("operation_uuid"), str) and x["operation_uuid"]]
        def task():
            for operation in accepted:
                self._system_execute(db, "cloud_outbox", {"method": "delete", "key": operation["operation_uuid"]})
                store = str(operation.get("store_name") or "")
                if operation.get("action") != "put" or not self._store_exists_record(db, store): continue
                rec = operation.get("record_data") or {}; rid = rec.get("id")
                if not isinstance(rid, int) or rid <= 0: continue
                current = self._execute_one(db, {"store": store, "method": "get", "key": rid})
                if not current or current.get("_cloudUuid") != operation.get("record_uuid"): continue
                current["_cloudRevision"] = max(int(current.get("_cloudRevision") or 0), max(0, int(operation.get("base_revision") or 0)) + 1)
                self._execute_one(db, {"store": store, "method": "put", "value": current})
            self._system_execute(db, "cloud_meta", {"method": "put", "value": {"key": "cloud_sync_conflicts", "value": json_dump(conflict_map if isinstance(conflict_map, dict) else {})}})
            return {"acknowledged": len(accepted)}
        return self._transaction(db, "readwrite", task)

    def _store_exists_record(self, db: sqlite3.Connection, store: str) -> bool:
        try:
            return bool(db.execute("SELECT 1 FROM bakry_sqlite_store_registry WHERE store_name=? AND store_kind='record' AND status='active'", (store,)).fetchone())
        except sqlite3.Error: return False

    def _meta_lease(self, db: sqlite3.Connection, payload: dict) -> bool:
        store, key, owner = payload.get("storeName"), payload.get("key"), payload.get("owner")
        if store != "cloud_meta": raise ValueError("أقفال SQLite تدعم cloud_meta فقط.")
        key = self._assert_sensitive_meta(key); options = payload.get("options") or {}; mode = options.get("mode")
        def task():
            row = self._system_execute(db, "cloud_meta", {"method": "get", "key": key}); value = row.get("value") if row else None; changed = False
            if mode == "acquire":
                if not value or float(value.get("expiresAt", 0)) <= float(options.get("now", 0)) or value.get("owner") == owner:
                    self._system_execute(db, "cloud_meta", {"method": "put", "value": {"key": key, "value": {"owner": owner, "expiresAt": float(options.get("expiresAt"))}}}); changed = True
            elif mode == "renew":
                if value and value.get("owner") == owner:
                    self._system_execute(db, "cloud_meta", {"method": "put", "value": {"key": key, "value": {"owner": owner, "expiresAt": float(options.get("expiresAt"))}}}); changed = True
            elif mode == "release" and value and value.get("owner") == owner:
                self._system_execute(db, "cloud_meta", {"method": "delete", "key": key}); changed = True
            return changed
        return self._transaction(db, "readwrite", task)

    def _snapshot(self, db: sqlite3.Connection, names: list[str]) -> dict:
        if not isinstance(names, list) or not names: raise TypeError("قائمة مخازن اللقطة غير صالحة.")
        unique = list(dict.fromkeys(self._assert_store(db, n) for n in names))
        def task(): return {name: self._execute_one(db, {"store": name, "method": "getAll"}) or [] for name in unique}
        return self._transaction(db, "readonly", task)

    def _inspect(self, db: sqlite3.Connection) -> dict:
        names = [r[0] for r in db.execute("SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active' ORDER BY store_name")]
        counts = {n: int(db.execute(f"SELECT COUNT(*) FROM {n}").fetchone()[0]) for n in names}
        integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
        total = sum(counts.values())
        return {"databaseName": CLEAN_DATABASE_NAME, "schemaVersion": int(db.execute("PRAGMA user_version").fetchone()[0]),
                "operationalStoreCount": len(names), "storeCounts": counts, "totalOperationalRows": total,
                "clean": total == 0, "integrityCheck": integrity, "integrityPassed": integrity == "ok",
                "sourceDatabaseCopied": False, "indexedDbTouched": False, "liveWritesEnabled": True,
                "role": "production-local-sqlite-business-database"}

    def _desktop_notification_summary(self, db: sqlite3.Connection, today: str, until: str) -> dict:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", today) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", until) or until < today:
            raise ValueError("نطاق تاريخ التنبيهات غير صالح.")
        status_expr = "lower(COALESCE(payment_status, json_extract(payload_json, '$.paymentStatus'), json_extract(payload_json, '$.status'), ''))"
        due_expr = "COALESCE(due_date, json_extract(payload_json, '$.dueDate'), '')"
        overdue_where = f"({status_expr}='overdue' OR ({status_expr}='pending' AND {due_expr}<>'' AND {due_expr}<?))"
        soon_where = f"({status_expr}='pending' AND {due_expr}>=? AND {due_expr}<=?)"
        overdue_count = int(db.execute(f"SELECT COUNT(*) FROM installments WHERE {overdue_where}", (today,)).fetchone()[0])
        soon_count = int(db.execute(f"SELECT COUNT(*) FROM installments WHERE {soon_where}", (today, until)).fetchone()[0])
        def sample(where: str, params: tuple, limit: int) -> list[dict]:
            sql = f"""SELECT i.id,
                COALESCE(json_extract(i.payload_json, '$.customerName'), json_extract(c.payload_json, '$.name'), 'عميل') AS customerName,
                COALESCE(json_extract(i.payload_json, '$.installmentNumber'), i.installment_number) AS installmentNumber,
                COALESCE(json_extract(i.payload_json, '$.amount'), i.amount, 0) AS amount,
                {due_expr.replace('payload_json', 'i.payload_json').replace('due_date', 'i.due_date')} AS dueDate
                FROM installments i LEFT JOIN customers c ON c.id=i.customer_id
                WHERE {where.replace('payment_status', 'i.payment_status').replace('payload_json', 'i.payload_json').replace('due_date', 'i.due_date')}
                ORDER BY dueDate ASC, i.id ASC LIMIT ?"""
            return [dict(row) for row in db.execute(sql, (*params, limit)).fetchall()]
        return {
            "overdueCount": overdue_count,
            "soonCount": soon_count,
            "overdue": sample(overdue_where, (today,), 4),
            "soon": sample(soon_where, (today, until), 3),
        }

    def _desktop_notification_digest(self, db: sqlite3.Connection, today: str, until: str) -> dict:
        """Return a small local-only reminder digest; no schema changes or writes."""
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", today) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", until) or until < today:
            raise ValueError("نطاق تاريخ التنبيهات غير صالح.")
        status_expr = "lower(COALESCE(i.payment_status, json_extract(i.payload_json,'$.paymentStatus'), json_extract(i.payload_json,'$.status'), ''))"
        due_expr = "COALESCE(i.due_date, json_extract(i.payload_json,'$.dueDate'), '')"
        amount_expr = "CAST(COALESCE(json_extract(i.payload_json,'$.amount'), i.amount, 0) AS REAL)"
        paid_expr = "CAST(COALESCE(json_extract(i.payload_json,'$.paidAmount'), json_extract(i.payload_json,'$.paid_amount'), i.paid_amount, 0) AS REAL)"
        installment_sql = f"""SELECT i.id,
            COALESCE(json_extract(i.payload_json,'$.customerId'), i.customer_id) AS customerId,
            COALESCE(json_extract(i.payload_json,'$.saleId'), i.sale_id) AS saleId,
            COALESCE(json_extract(i.payload_json,'$.customerName'), json_extract(c.payload_json,'$.name'), 'عميل') AS customerName,
            json_extract(c.payload_json,'$.phone') AS customerPhone,
            COALESCE(json_extract(i.payload_json,'$.installmentNumber'), i.installment_number) AS installmentNumber,
            {amount_expr} AS amount, {paid_expr} AS paidAmount,
            {due_expr} AS dueDate,
            COALESCE(json_extract(s.payload_json,'$.invoiceNo'), json_extract(i.payload_json,'$.invoiceNo'), '') AS invoiceNo,
            json_extract(s.payload_json,'$.g1_name') AS g1Name, json_extract(s.payload_json,'$.g1_phone') AS g1Phone,
            json_extract(s.payload_json,'$.g2_name') AS g2Name, json_extract(s.payload_json,'$.g2_phone') AS g2Phone,
            json_extract(s.payload_json,'$.g3_name') AS g3Name, json_extract(s.payload_json,'$.g3_phone') AS g3Phone,
            {status_expr} AS status
            FROM installments i
            LEFT JOIN customers c ON c.id=COALESCE(i.customer_id, CAST(json_extract(i.payload_json,'$.customerId') AS INTEGER))
            LEFT JOIN sales s ON s.id=COALESCE(i.sale_id, CAST(json_extract(i.payload_json,'$.saleId') AS INTEGER))
            WHERE {due_expr}<>'' AND {due_expr}<=?
              AND ({amount_expr}-{paid_expr})>0.009
              AND {status_expr} NOT IN ('paid','fully_paid','مسدد','مسدد بالكامل','cancelled','canceled')
            ORDER BY {due_expr} DESC, i.id DESC LIMIT 200"""
        installments = [dict(row) for row in db.execute(installment_sql, (until,)).fetchall()]

        promise_sql = """SELECT n.id,
            CAST(json_extract(n.payload_json,'$.customerId') AS INTEGER) AS customerId,
            CAST(json_extract(n.payload_json,'$.saleId') AS INTEGER) AS saleId,
            COALESCE(json_extract(c.payload_json,'$.name'), json_extract(n.payload_json,'$.customerName'), 'عميل') AS customerName,
            json_extract(c.payload_json,'$.phone') AS customerPhone,
            COALESCE(json_extract(s.payload_json,'$.invoiceNo'), json_extract(n.payload_json,'$.invoiceNo'), '') AS invoiceNo,
            CAST(COALESCE(json_extract(n.payload_json,'$.amount'),0) AS REAL) AS amount,
            COALESCE(json_extract(n.payload_json,'$.promisedDate'),'') AS promisedDate,
            COALESCE(json_extract(n.payload_json,'$.promisedTime'),'09:00') AS promisedTime,
            COALESCE(json_extract(s.payload_json,'$.g1_name'),'') AS g1Name, json_extract(s.payload_json,'$.g1_phone') AS g1Phone,
            COALESCE(json_extract(s.payload_json,'$.g2_name'),'') AS g2Name, json_extract(s.payload_json,'$.g2_phone') AS g2Phone,
            COALESCE(json_extract(s.payload_json,'$.g3_name'),'') AS g3Name, json_extract(s.payload_json,'$.g3_phone') AS g3Phone,
            COALESCE(json_extract(n.payload_json,'$.status'),'pending') AS status
            FROM collection_notes n
            LEFT JOIN customers c ON c.id=CAST(json_extract(n.payload_json,'$.customerId') AS INTEGER)
            LEFT JOIN sales s ON s.id=CAST(json_extract(n.payload_json,'$.saleId') AS INTEGER)
            WHERE json_extract(n.payload_json,'$.noteType')='payment-promise'
              AND lower(COALESCE(json_extract(n.payload_json,'$.status'),'pending')) NOT IN ('fulfilled','cancelled','canceled')
              AND COALESCE(json_extract(n.payload_json,'$.promisedDate'),'')<>''
              AND COALESCE(json_extract(n.payload_json,'$.promisedDate'),'')>=date(?,'-14 days')
              AND COALESCE(json_extract(n.payload_json,'$.promisedDate'),'')<=?
            ORDER BY json_extract(n.payload_json,'$.promisedDate') ASC, n.id ASC LIMIT 200"""
        promises = [dict(row) for row in db.execute(promise_sql, (today, until)).fetchall()]
        return {"installments": installments, "promises": promises, "generatedAt": datetime.now().isoformat(timespec="seconds")}

    def dispatch(self, action: str, payload: dict | None = None, progress_callback=None) -> Any:
        payload = payload or {}
        with self._lock:
            if action == "hello":
                return {"workerVersion": "9.4.20-r64-native", "workerType": "LocalFastAPI", "runtimeVersion": "python-3.12", "engineVersion": "1.0.0-native", "sqliteVersion": sqlite3.sqlite_version, "bridgeProtocol": 13, "originLockRequired": False, "liveWritesEnabled": True, "sourceEngine": "SQLite Native/Python", "storageBackend": "Local File + WAL", "supportedStages": ["desktop-native-sqlite", "manual-update-check", "local-offline"]}
            if action == "open-clean-database" or action == "open-database":
                return self.open_business(payload.get("databaseName", CLEAN_DATABASE_NAME))
            if action in ("close-clean-database", "close-database"):
                return self.close_business(payload.get("databaseName", CLEAN_DATABASE_NAME))
            if action == "inspect-clean-database": return self._inspect(self.require_db())
            if action == "desktop-notification-summary":
                return self._desktop_notification_summary(self.require_db(payload.get("databaseName")), str(payload.get("today") or ""), str(payload.get("until") or ""))
            if action == "desktop-notification-digest":
                return self._desktop_notification_digest(self.require_db(payload.get("databaseName")), str(payload.get("today") or ""), str(payload.get("until") or ""))
            if action == "inspect":
                opened = self.db is not None
                return {"status": "ready" if opened else "not-open", "engineLoaded": True, "persistentStorage": True,
                        "workerType": "LocalFastAPI", "liveWritesEnabled": opened, "businessDatabaseOpened": opened,
                        "sourceEngine": "SQLite Native/Python", "sqliteVersion": sqlite3.sqlite_version}
            if action == "smoke-test":
                db = self.require_db(); marker = str(uuid.uuid4())
                db.execute("CREATE TABLE IF NOT EXISTS bakry_runtime_probe(id INTEGER PRIMARY KEY, marker TEXT NOT NULL)")
                db.execute("INSERT INTO bakry_runtime_probe(marker) VALUES(?)", (marker,))
                row = db.execute("SELECT marker FROM bakry_runtime_probe WHERE marker=?", (marker,)).fetchone()
                return {"status": "passed" if row and row[0] == marker else "failed", "sqliteVersion": sqlite3.sqlite_version, "sourceEngine": "SQLite Native/Python"}
            dbname = payload.get("databaseName")
            if action == "desktop-save-backup":
                db = self.require_db(dbname)
                return self.save_backup(db, payload)
            if action.startswith("database-") or action in ("open-database", "import-json-stage"):
                if action not in ("database-startup-check",) or dbname is not None:
                    db = self.require_db(dbname)
            if action == "database-execute":
                operations = payload.get("operations") or []
                if not isinstance(operations, list): raise TypeError("قائمة عمليات التخزين غير صالحة.")
                options = payload.get("options") or {}
                mode = options.get("mode") or ("readwrite" if any(x.get("method") in ("add", "put", "delete", "clear") for x in operations if isinstance(x, dict)) else "readonly")
                if mode not in ("readonly", "readwrite"): raise ValueError("وضع المعاملة غير صالح.")
                if mode == "readonly" and any(x.get("method") in ("add", "put", "delete", "clear") for x in operations if isinstance(x, dict)):
                    raise ValueError("لا يمكن تنفيذ كتابة داخل معاملة قراءة فقط.")
                executor = self._journaled_execute_one if mode == "readwrite" else self._execute_one
                return self._transaction(db, mode, lambda: [executor(db, x) for x in operations])
            if action == "database-change-journal-pending":
                state = db.execute("SELECT last_exported_sequence FROM bakry_local_change_state WHERE id=1").fetchone()
                after = int(state[0] if state else 0)
                rows = db.execute("SELECT sequence,created_at,store_name,operation,record_id,before_json,after_json FROM bakry_local_change_journal WHERE sequence>? ORDER BY sequence LIMIT 1000", (after,)).fetchall()
                records = [{"sequence": int(row[0]), "createdAt": row[1], "store": row[2], "operation": row[3], "recordId": row[4], "before": json_load(row[5]), "after": json_load(row[6])} for row in rows]
                return {"records": records, "lastExportedSequence": after, "throughSequence": records[-1]["sequence"] if records else after}
            if action == "database-change-journal-ack":
                through = int(payload.get("throughSequence") or 0)
                state = db.execute("SELECT last_exported_sequence FROM bakry_local_change_state WHERE id=1").fetchone()
                current = int(state[0] if state else 0)
                maximum = int(db.execute("SELECT COALESCE(MAX(sequence),0) FROM bakry_local_change_journal").fetchone()[0])
                if through < current or through > maximum:
                    raise ValueError("موضع تأكيد سجل التغييرات غير صالح.")
                db.execute("UPDATE bakry_local_change_state SET last_exported_sequence=? WHERE id=1", (through,))
                return {"acknowledged": True, "throughSequence": through}
            if action == "database-commit-batch": return self._commit_batch(db, payload.get("payload") or {})
            if action == "database-clear-operational-data": return self._clear_operational_data(db, payload.get("payload") or {})
            if action == "database-clear-audit-logs": return self._clear_audit_logs(db, payload.get("payload") or {})
            if action == "database-acknowledge-outbox":
                args = payload.get("payload") or {}; return self._acknowledge_outbox(db, args.get("operations") or [], args.get("conflictMap") or {})
            if action == "database-meta-lease": return self._meta_lease(db, payload.get("payload") or {})
            if action == "database-snapshot": return self._snapshot(db, (payload.get("payload") or {}).get("storeNames") or [])
            if action == "database-has-store":
                name = self._assert_store(db, payload.get("storeName")); return {"supported": True}
            if action == "database-has-index":
                try: self._index_descriptor(db, str(payload.get("storeName") or ""), str(payload.get("indexName") or "")); return {"supported": True}
                except ValueError: return {"supported": False}
            if action == "database-validate-record":
                store = self._assert_store(db, payload.get("storeName")); rec, projection = self._normalize_record(db, store, payload.get("record"))
                return {"store": store, "record": rec, "projection": projection, "fieldsValidated": len(self._field_rules(db, store)), "schemaVersion": SCHEMA_VERSION}
            if action == "database-delete-policy": return self._delete_policy(db, str(payload.get("storeName") or ""), payload.get("recordId"))
            if action == "database-startup-check":
                quick = db.execute("PRAGMA quick_check(1)").fetchone()[0]; return {"quickCheck": quick, "passed": quick == "ok", "businessDatabase": True, "liveWritesEnabled": True}
            if action == "database-integrity-check":
                value = db.execute("PRAGMA integrity_check").fetchone()[0]; return {"integrityCheck": value, "passed": value == "ok", "businessDatabase": True, "liveWritesEnabled": True}
            if action == "database-storage-stats":
                p = self.db_path; return {"databaseName": CLEAN_DATABASE_NAME, "databaseBytes": p.stat().st_size if p.exists() else 0,
                                           "sqliteVersion": sqlite3.sqlite_version, "schemaVersion": SCHEMA_VERSION, "journalMode": db.execute("PRAGMA journal_mode").fetchone()[0]}
            if action == "database-export-snapshot":
                temp = self.data_dir / f"export-{uuid.uuid4().hex}.sqlite"
                target = self._new_connection(temp)
                try:
                    db.backup(target)
                    check = target.execute("PRAGMA quick_check(1)").fetchone()[0]
                    if check != "ok":
                        raise RuntimeError(f"فشل فحص نسخة التصدير: {check}.")
                finally:
                    target.close()
                try:
                    raw = temp.read_bytes()
                    return {"format": "sqlite-base64", "bytesBase64": base64.b64encode(raw).decode("ascii"), "size": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
                finally: temp.unlink(missing_ok=True)
            if action == "database-import-json-batch": return self.import_json_batch(db, payload, progress_callback)
            if action == "database-restore-sqlite-batched": return self.restore_sqlite_batched(db, payload, progress_callback)
            if action in ("license-db-read-atomic", "license-db-activate-atomic", "license-db-touch-atomic", "license-db-inspect-atomic"):
                return self._license_dispatch(action, payload)
            if action == "license-db-open": return self._license_open(payload.get("installationId"))
            if action == "license-db-close": return {"closed": True, "atomicOperations": True}
            if action == "database-restore-exact": raise RuntimeError("الاستعادة الأرشيفية القديمة غير مفعلة في سطح Windows؛ استخدم استيراد JSON التشغيلي.")
            if action in ("stage-b5-core-probe", "stage-b52-stability-probe", "stage-b52-timeout-probe", "stage3g-write-record", "stage3g-read-record", "stage5-shadow-start", "stage5-shadow-write-batch", "stage5-shadow-readback", "stage5b-shadow-begin", "stage5b-shadow-write-batch", "stage5b-shadow-finalize", "stage5b-shadow-readback-page", "stage5b-shadow-inspect", "stage5b-shadow-discard"):
                raise RuntimeError("اختبارات OPFS/Worker القديمة غير جزء من سطح التشغيل الأصلي لبرنامج Windows.")
            raise ValueError(f"إجراء SQLite غير معروف أو غير مدعوم في سطح Windows: {action}.")

    def save_backup(self, db: sqlite3.Connection, payload: dict) -> dict:
        automatic = bool(payload.get("automatic", False))
        folder = self.data_dir / "backups"
        folder.mkdir(parents=True, exist_ok=True)
        prefix = "Bakry_ERP_SQLite_Auto_" if automatic else "Bakry_ERP_SQLite_Manual_"
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        target = folder / f"{prefix}{stamp}.sqlite"
        temp = folder / f".{target.stem}.{uuid.uuid4().hex}.tmp"
        output = self._new_connection(temp)
        try:
            db.backup(output)
            integrity = output.execute("PRAGMA integrity_check").fetchone()[0]
            if integrity != "ok":
                raise RuntimeError(f"فشل فحص قاعدة النسخة الاحتياطية: {integrity}.")
        finally:
            output.close()
        raw = temp.read_bytes()
        if len(raw) < 100 or raw[:16] != b"SQLite format 3\x00":
            temp.unlink(missing_ok=True)
            raise RuntimeError("ملف النسخة الاحتياطية الناتج ليس ملف SQLite صالحًا.")
        digest = hashlib.sha256(raw).hexdigest()
        # Read-back before publishing the filename; the previous backup remains untouched.
        verify_uri = temp.resolve().as_uri() + "?mode=ro"
        verify = self._new_connection(verify_uri, uri=True)
        try:
            result = verify.execute("PRAGMA quick_check(1)").fetchone()[0]
            if result != "ok": raise RuntimeError(f"فشل التحقق من النسخة الاحتياطية: {result}.")
        finally:
            verify.close()
        temp.replace(target)
        keep = 5
        candidates = sorted(folder.glob(f"{prefix}*.sqlite"), key=lambda f: f.name, reverse=True)
        for stale in candidates[keep:]:
            try: stale.unlink()
            except OSError: pass
        return {"saved": True, "location": str(folder), "path": str(target.resolve()), "filename": target.name, "bytes": len(raw), "sha256": digest,
                "format": "sqlite", "automatic": automatic, "verified": True, "storageStats": {"databaseBytes": self.db_path.stat().st_size if self.db_path.exists() else 0}}

    def restore_sqlite_batched(self, db: sqlite3.Connection, payload: dict, progress_callback=None) -> dict:
        """Restore a verified schema-v8 SQLite backup using bounded page batches.

        The currently-open business database is first persisted as a verified safety
        backup and copied to an in-memory rollback image. Incoming data is validated
        before the live connection is touched. Any failure during cutover triggers a
        rollback from the in-memory image; the on-disk safety backup remains available.
        """
        if payload.get("databaseName") != CLEAN_DATABASE_NAME or db is not self.db:
            raise ValueError("استعادة SQLite مسموحة فقط لقاعدة الأعمال المحلية المعتمدة.")
        raw_b64 = str(payload.get("bytesBase64") or "")
        expected_hash = str(payload.get("sha256") or "").lower()
        source_name = str(payload.get("sourceFileName") or "backup.sqlite")[:240]
        if not raw_b64 or len(raw_b64) > 230 * 1024 * 1024:
            raise ValueError("حجم ملف SQLite غير صالح أو يتجاوز حد النقل الآمن.")
        if not re.fullmatch(r"[a-f0-9]{64}", expected_hash):
            raise ValueError("بصمة SHA-256 لملف SQLite غير صالحة.")
        try:
            raw = base64.b64decode(raw_b64, validate=True)
        except Exception as exc:
            raise ValueError("تعذر فك ملف SQLite المرسل؛ لم يتم لمس قاعدة البيانات الحالية.") from exc
        if len(raw) < 100 or raw[:16] != b"SQLite format 3\x00":
            raise ValueError("الملف المختار ليس نسخة SQLite سليمة.")
        digest = hashlib.sha256(raw).hexdigest()
        if digest != expected_hash:
            raise ValueError("فشلت مطابقة بصمة الملف؛ أوقفنا الاستعادة لحماية البيانات.")

        # Keep the validated source as a short-lived read-only file. A deserialized
        # in-memory connection cannot safely open SQLite snapshots whose header
        # records WAL mode; file-backed read-only access handles those snapshots.
        source_snapshot_path = self.data_dir / f".hf9-restore-source-{uuid.uuid4().hex}.sqlite"
        source_snapshot_path.write_bytes(raw)
        incoming = self._new_connection(source_snapshot_path.resolve().as_uri() + "?mode=ro", uri=True)
        try:
            version = int(incoming.execute("PRAGMA user_version").fetchone()[0])
            if version != SCHEMA_VERSION:
                raise ValueError(f"إصدار مخطط النسخة {version} لا يطابق الإصدار المدعوم {SCHEMA_VERSION}.")
            tables = {row[0] for row in incoming.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            required = {"customers", "sales", "installments", "transactions", "bakry_sqlite_store_registry"}
            missing = sorted(required - tables)
            if missing:
                raise ValueError("النسخة لا تحتوي جداول التشغيل الأساسية: " + ", ".join(missing))
            integrity = incoming.execute("PRAGMA integrity_check").fetchone()[0]
            if integrity != "ok":
                raise ValueError(f"فشل فحص سلامة النسخة: {integrity}.")
            foreign_violations = incoming.execute("PRAGMA foreign_key_check").fetchall()
            if foreign_violations:
                raise ValueError(f"النسخة تحتوي {len(foreign_violations)} مخالفة علاقات؛ لم نعتمدها.")

            # A durable rollback file is mandatory before any change to the live DB.
            safety = self.save_backup(db, {"automatic": False})
            if not safety.get("saved") or not safety.get("verified"):
                raise RuntimeError("لم نتمكن من إنشاء نسخة أمان موثقة من قاعدة البيانات الحالية؛ أوقفنا الاستعادة.")

            rollback = sqlite3.connect(":memory:", isolation_level=None)
            rollback.row_factory = sqlite3.Row
            self._register_json_compat(rollback)
            try:
                db.backup(rollback, pages=128, sleep=0.01)
                rollback_check = rollback.execute("PRAGMA integrity_check").fetchone()[0]
                if rollback_check != "ok":
                    raise RuntimeError("فشل التحقق من صورة التراجع؛ لم نبدأ الاستعادة.")
                page_total = max(1, int(incoming.execute("PRAGMA page_count").fetchone()[0]))
                if progress_callback:
                    progress_callback({"phase": "validated", "percent": 8, "processedPages": 0, "totalPages": page_total, "source": source_name})

                def report(status, remaining, total):
                    # sqlite3 backup callback: status, remaining pages, total pages.
                    completed = max(0, int(total) - int(remaining))
                    pct = 10 + (completed / max(1, int(total))) * 84
                    if progress_callback:
                        progress_callback({"phase": "restoring-pages", "percent": min(94, pct), "processedPages": completed, "totalPages": int(total), "sqliteStatus": int(status)})

                try:
                    incoming.backup(db, pages=128, progress=report, sleep=0.01)
                    result_integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
                    result_version = int(db.execute("PRAGMA user_version").fetchone()[0])
                    result_fk = db.execute("PRAGMA foreign_key_check").fetchall()
                    if result_integrity != "ok" or result_version != SCHEMA_VERSION or result_fk:
                        raise RuntimeError(f"فشل التحقق بعد الاستعادة: integrity={result_integrity}, schema={result_version}, foreignKeys={len(result_fk)}.")
                    db.execute("PRAGMA foreign_keys=ON")
                except Exception:
                    # Restore the exact pre-operation state before returning an error.
                    rollback.backup(db, pages=128, sleep=0.01)
                    restored_check = db.execute("PRAGMA integrity_check").fetchone()[0]
                    if restored_check != "ok":
                        raise RuntimeError("تعذر إكمال التراجع الآلي. نسخة الأمان الموثقة محفوظة في: " + str(safety.get("path") or safety.get("filename")))
                    raise
                if progress_callback:
                    progress_callback({"phase": "complete", "percent": 100, "processedPages": page_total, "totalPages": page_total, "integrityCheck": "ok"})
                return {
                    "restored": True, "sourceFileName": source_name, "sourceBytes": len(raw),
                    "sourceSha256": digest, "schemaVersion": SCHEMA_VERSION,
                    "integrityCheck": "ok", "foreignKeyViolations": 0,
                    "safetyBackup": {"filename": safety.get("filename"), "path": safety.get("path"), "sha256": safety.get("sha256"), "verified": True},
                    "restoreMethod": "sqlite-backup-api-page-batches", "batchPages": 128
                }
            finally:
                rollback.close()
        finally:
            incoming.close()
            source_snapshot_path.unlink(missing_ok=True)
            Path(str(source_snapshot_path) + "-wal").unlink(missing_ok=True)
            Path(str(source_snapshot_path) + "-shm").unlink(missing_ok=True)

    def import_json_batch(self, db: sqlite3.Connection, payload: dict, progress_callback=None) -> dict:
        """Lossless archive-first JSON import for the supported operational projection.

        Every source row is archived. Operational rows are inserted only after schema
        validation; existing business rows are never overwritten. The full legacy
        relation-reconciliation importer remains covered by a separate later stage.
        """
        entries = payload.get("sourceEntries") or []
        total = int(payload.get("totalRecords") or 0)
        source_hash = str(payload.get("sourceSha256") or "").lower()
        import_id = str(payload.get("importId") or f"import-{uuid.uuid4().hex}")[:100]
        if not re.fullmatch(r"[a-f0-9]{64}", source_hash): raise ValueError("بصمة ملف JSON غير صالحة.")
        if not entries or not isinstance(entries, list): raise ValueError("لا توجد سجلات مصدرية للاستيراد.")
        source_total = sum(len(e.get("records") or []) for e in entries if isinstance(e, dict) and isinstance(e.get("records"), list))
        if source_total != total: raise ValueError("عدد سجلات المصدر لا يطابق تقرير الاستيراد.")
        prior = db.execute("SELECT import_id,source_record_count,imported_record_count,operational_record_count,preserved_record_count FROM bakry_json_import_history WHERE source_sha256=?", (source_hash,)).fetchone()
        if prior:
            return {"alreadyImported": True, "importedRecordCount": int(prior["preserved_record_count"]), "importedOperationalRecords": int(prior["operational_record_count"]),
                    "preservedRawRecords": int(prior["preserved_record_count"]), "preservedOnlyRecords": int(prior["preserved_record_count"]-prior["operational_record_count"]), "skippedRecords": 0}
        active = [r[0] for r in db.execute("SELECT store_name FROM bakry_sqlite_store_registry WHERE store_kind='record' AND status='active' ORDER BY store_name")]
        table_map = payload.get("tables") or {}
        counts = {str(k): len(v) for k,v in table_map.items() if isinstance(v,list)}
        # Keep all original records even when a source key is unknown or protected.
        imported_at = utc_now(); preserved = 0; operational = 0; preserved_only = 0; imported_counts = {}
        last_reported = 0
        def task():
            nonlocal preserved, operational, preserved_only, last_reported
            for entry in entries:
                source_name = str(entry.get("sourceName") or "(empty-key)")
                target = entry.get("targetStore") if entry.get("targetStore") in active else None
                records = entry.get("records") or []
                for ordinal, record in enumerate(records):
                    candidate = None
                    reason = "unknown-or-protected-source-store" if not target else "record-not-operationally-projectable"
                    if target and isinstance(record, dict):
                        try:
                            clean = dict(record)
                            rid = clean.get("id")
                            if not isinstance(rid, int) or rid <= 0 or db.execute(f"SELECT 1 FROM {target} WHERE id=?", (rid,)).fetchone():
                                clean["_bakryImportOriginalId"] = rid; clean["_bakryImportIdGenerated"] = True
                                clean["id"] = max(1, int(db.execute(f"SELECT COALESCE(MAX(id),0)+1 FROM {target}").fetchone()[0]))
                            candidate = (clean, self._normalize_record(db, target, clean))
                            reason = None
                        except Exception as exc:
                            reason = f"domain-validation:{str(exc)[:240]}"
                    if candidate:
                        clean, (validated, projection) = candidate
                        try:
                            # Inserts run after parent tables in supplied source order. Missing FK parents remain archived-only.
                            existing = [n for n in projection if n in {c[1] for c in db.execute(f"PRAGMA table_info({target})")}]
                            columns = ["id", "cloud_uuid", "cloud_revision", "payload_json", "imported_from_json", *existing]
                            values = [validated["id"], validated.get("_cloudUuid"), int(validated.get("_cloudRevision") or 0), json_dump(validated), 1, *[projection[x] for x in existing]]
                            db.execute(f"INSERT INTO {target}({','.join(columns)}) VALUES({','.join('?' for _ in columns)})", values)
                            db.execute("INSERT INTO bakry_local_change_journal(created_at,store_name,operation,record_id,before_json,after_json) VALUES(?,?,?,?,NULL,?)",
                                       (imported_at, target, "import", str(validated["id"]), json_dump(validated)))
                            operational += 1; imported_counts[target] = imported_counts.get(target, 0)+1
                        except sqlite3.Error as exc:
                            reason = f"sqlite-projection:{str(exc)[:240]}"
                    if candidate and reason is None:
                        disposition, target_id = "operational", validated["id"]
                    else:
                        disposition, target_id = "preserved-only", None; preserved_only += 1
                    db.execute("INSERT INTO bakry_import_preserved_records(import_id,source_sha256,source_store,source_ordinal,source_record_id,record_json,target_store,target_record_id,disposition,reason,imported_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                        (import_id, source_hash, source_name, ordinal, str(record.get("id")) if isinstance(record, dict) and record.get("id") is not None else None, json_dump(record), target, target_id, disposition, reason, imported_at))
                    preserved += 1
                    if progress_callback and (preserved - last_reported >= 250 or preserved == total):
                        last_reported = preserved
                        try: progress_callback({"phase": "importing", "percent": 18 + (preserved / max(1, total)) * 80, "processed": preserved, "validated": preserved, "total": total, "store": source_name})
                        except Exception: pass
            db.execute("INSERT INTO bakry_json_import_history(import_id,source_sha256,source_file_name,imported_at,source_record_count,imported_record_count,table_counts_json,remapped_ids_json,unresolved_relationships_json,operational_record_count,preserved_record_count,preservation_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                (import_id, source_hash, str(payload.get("sourceFileName") or "")[:240], imported_at, total, operational, json_dump(counts), json_dump({}), json_dump([]), operational, preserved, 1))
            return True
        self._transaction(db, "readwrite", task)
        result = {"imported": True, "importId": import_id, "importedRecordCount": preserved, "preservedRawRecords": preserved,
                "importedOperationalRecords": operational, "preservedOnlyRecords": preserved_only, "skippedRecords": 0,
                "tableCounts": imported_counts, "integrityCheck": db.execute("PRAGMA integrity_check").fetchone()[0],
                "foreignKeyViolations": len(db.execute("PRAGMA foreign_key_check").fetchall()), "remappedRecords": 0, "unresolvedRelationships": [],
                "atomicTransaction": True, "note": "نسخة Windows تستخدم الاستيراد المحافظ archive-first؛ تظل إعادة مطابقة العلاقات المتقدمة مرحلة تحقق منفصلة."}
        if progress_callback:
            try: progress_callback({"phase": "complete", "percent": 100, "processed": total, "validated": total, "total": total})
            except Exception: pass
        return result

    # Local license functions use a physically separate SQLite file, never the business DB.
    def _license_open(self, installation_id: str) -> dict:
        if not re.fullmatch(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}", str(installation_id or "")):
            raise ValueError("Installation ID غير صحيح.")
        conn = self._connect(self.license_path)
        schema = self.schema_dir / "license-schema-v1.sql"
        if not schema.is_file(): conn.close(); raise RuntimeError("مخطط قاعدة التراخيص غير موجود.")
        conn.executescript(schema.read_text(encoding="utf-8"))
        row = conn.execute("SELECT installation_id FROM license_runtime_state WHERE singleton=1").fetchone()
        if row and row[0] != installation_id: conn.close(); raise RuntimeError("قاعدة التراخيص مرتبطة بتثبيت مختلف؛ تم إيقاف التفعيل.")
        if not row: conn.execute("INSERT INTO license_runtime_state(singleton,installation_id,active_license_id,last_seen_utc,last_seen_hmac,updated_at) VALUES(1,?,NULL,NULL,NULL,?)", (installation_id, utc_now()))
        integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
        conn.close()
        if integrity != "ok": raise RuntimeError("فشل فحص قاعدة التراخيص المحلية.")
        return {"opened": True, "databaseName": LICENSE_DATABASE_NAME, "schemaVersion": 1, "integrityCheck": integrity, "purpose": "local-license-only", "businessDataTouched": False}

    @staticmethod
    def _assert_license_device_binding(token: str) -> None:
        """Reject a fingerprint-bound license when copied to another Windows install.

        Legacy signed tokens without a deviceFingerprint remain valid for upgrade
        compatibility; all newly issued tokens include the claim.
        """
        parts = str(token or "").strip().split(".")
        if len(parts) != 3 or parts[0] != "BKRY1":
            raise RuntimeError("صيغة الترخيص المخزن غير صحيحة.")
        try:
            raw = base64.urlsafe_b64decode(parts[1] + "=" * ((4 - len(parts[1]) % 4) % 4))
            payload = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise RuntimeError("تعذر قراءة بيانات الترخيص المرتبطة بالجهاز.") from exc
        claimed = payload.get("deviceFingerprint") if isinstance(payload, dict) else None
        if claimed is None:
            return
        claimed = str(claimed).lower()
        if not re.fullmatch(r"[a-f0-9]{64}", claimed):
            raise RuntimeError("بصمة الجهاز داخل الترخيص غير صالحة.")
        actual = get_device_fingerprint().lower()
        if not hmac.compare_digest(claimed, actual):
            raise RuntimeError("هذا الترخيص مرتبط بتثبيت Windows آخر؛ تم منع استخدام قاعدة الترخيص المنسوخة.")

    def _license_dispatch(self, action: str, payload: dict) -> dict:
        data = payload.get("data") or {}; record = payload.get("record") or {}; installation_id = payload.get("installationId") or record.get("installationId") or data.get("installationId")
        opened = self._license_open(installation_id)
        conn = self._connect(self.license_path)
        try:
            state = conn.execute("SELECT * FROM license_runtime_state WHERE singleton=1").fetchone()
            if action == "license-db-read-atomic":
                current = None
                if state["active_license_id"]:
                    row = conn.execute("SELECT license_id AS licenseId,installation_id AS installationId,token,token_fingerprint AS tokenFingerprint,plan,plan_label AS planLabel,issued_at AS issuedAt,expires_at AS expiresAt,activated_at AS activatedAt,customer_name AS customerName,issuer_key_id AS issuerKeyId FROM license_activations WHERE license_id=?", (state["active_license_id"],)).fetchone()
                    current = dict(row) if row else None
                    if current and current.get("token"):
                        self._assert_license_device_binding(current["token"])
                return {"databaseName": LICENSE_DATABASE_NAME, "state": {"installationId": state["installation_id"], "activeLicenseId": state["active_license_id"], "lastSeenUtc": state["last_seen_utc"], "lastSeenHmac": state["last_seen_hmac"], "updatedAt": state["updated_at"]}, "current": current}
            if action == "license-db-inspect-atomic":
                return {"databaseName": LICENSE_DATABASE_NAME, "integrityCheck": conn.execute("PRAGMA integrity_check").fetchone()[0], "integrityPassed": True,
                        "activationCount": conn.execute("SELECT COUNT(*) FROM license_activations").fetchone()[0], "historyCount": conn.execute("SELECT COUNT(*) FROM license_activation_history").fetchone()[0],
                        "installationId": state["installation_id"], "activeLicenseId": state["active_license_id"], "persistent": True, "businessDataTouched": False, "liveBusinessWritesEnabled": False}
            if action == "license-db-touch-atomic":
                data = payload.get("data") or {}; license_id = str(data.get("licenseId") or "").lower()
                active = conn.execute("SELECT token FROM license_activations WHERE license_id=?", (license_id,)).fetchone()
                if not state["active_license_id"] or state["active_license_id"] != license_id or not active:
                    raise RuntimeError("لا يمكن تحديث وقت تشغيل ترخيص غير نشط.")
                self._assert_license_device_binding(active["token"])
                incoming = data.get("lastSeenUtc"); hmac_value = str(data.get("lastSeenHmac") or "").lower()
                if not incoming or not re.fullmatch(r"[a-f0-9]{64}", hmac_value): raise ValueError("بصمة أو تاريخ ساعة الترخيص غير صالح.")
                prior = state["last_seen_utc"]
                if prior and incoming < prior: return {"clockRollback": True, "lastSeenUtc": prior, "lastSeenHmac": state["last_seen_hmac"]}
                if not prior or incoming > prior:
                    conn.execute("UPDATE license_runtime_state SET last_seen_utc=?,last_seen_hmac=?,updated_at=? WHERE singleton=1", (incoming, hmac_value, utc_now()))
                    return {"clockRollback": False, "updated": True, "lastSeenUtc": incoming, "lastSeenHmac": hmac_value}
                return {"clockRollback": False, "updated": False, "lastSeenUtc": prior, "lastSeenHmac": state["last_seen_hmac"]}
            if action == "license-db-activate-atomic":
                # License signature verification is intentionally enforced here in native Python,
                # using the same pinned P-256 SPKI key as the browser Worker.
                return self._license_activate(conn, state, record)
        finally:
            conn.close()
        raise ValueError("إجراء ترخيص غير معروف.")

    def _license_activate(self, conn: sqlite3.Connection, state: sqlite3.Row, record: dict) -> dict:
        try:
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import ec
            from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
            from cryptography.exceptions import InvalidSignature
        except ImportError as exc:
            raise RuntimeError("مكتبة cryptography مطلوبة للتحقق من توقيع الترخيص.") from exc
        token = str(record.get("token") or "").strip(); parts = token.split(".")
        if len(parts) != 3 or parts[0] != "BKRY1" or len(parts[1]) > 8192 or len(parts[2]) > 256: raise ValueError("صيغة كود الترخيص غير صحيحة.")
        raw_payload = base64.urlsafe_b64decode(parts[1] + "=" * ((4-len(parts[1])%4)%4)); payload = json.loads(raw_payload)
        pub_der = base64.b64decode("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEmtqcYgRviY5AQDO32qshyoUVdjpD/u/hbMuxigINQCIFOeCxPS3jMdxwYuq2KD3/EuXjyPk4h6Ckq8MIo5kr2w==")
        public_key = serialization.load_der_public_key(pub_der)
        signature = base64.urlsafe_b64decode(parts[2] + "=" * ((4-len(parts[2])%4)%4))
        if len(signature) == 64:  # WebCrypto ECDSA (P-256) uses IEEE-P1363 r||s.
            signature = encode_dss_signature(int.from_bytes(signature[:32], "big"), int.from_bytes(signature[32:], "big"))
        try: public_key.verify(signature, parts[1].encode("ascii"), ec.ECDSA(hashes.SHA256()))
        except InvalidSignature as exc: raise RuntimeError("رفضت طبقة SQLite كودًا لا يحمل توقيع Bakry موثوقًا.") from exc
        claimed_device = payload.get("deviceFingerprint")
        if claimed_device is not None:
            if not re.fullmatch(r"[a-f0-9]{64}", str(claimed_device).lower()):
                raise ValueError("بصمة الجهاز داخل كود الترخيص غير صالحة.")
            actual_device = get_device_fingerprint().lower()
            if not hmac.compare_digest(str(claimed_device).lower(), actual_device):
                raise RuntimeError("كود الترخيص صادر لجهاز Windows آخر.")
        expected_installation = str(state["installation_id"])
        lid = str(payload.get("licenseId") or "").lower(); plan = payload.get("plan")
        plans = {"permanent", "annual", "semiannual", "quarterly", "custom"}
        if payload.get("app") != "bakry-erp-local" or payload.get("version") != 1 or payload.get("installationId") != expected_installation or plan not in plans: raise ValueError("حقول الترخيص أو هوية الجهاز غير صحيحة.")
        expires = payload.get("expiresAt"); issued = payload.get("issuedAt")
        if not issued or (plan == "permanent" and expires is not None) or (plan != "permanent" and not expires): raise ValueError("مدة الترخيص غير متوافقة مع نوع الاشتراك.")
        fingerprint = hashlib.sha256(token.encode("utf-8")).hexdigest()
        if str(record.get("tokenFingerprint") or "").lower() != fingerprint or str(record.get("licenseId") or "").lower() != lid or str(record.get("plan") or "") != plan: raise ValueError("بيانات التفعيل لا تطابق الكود الموقع.")
        if conn.execute("SELECT 1 FROM license_activations WHERE license_id=? OR token_fingerprint=?", (lid, fingerprint)).fetchone(): raise RuntimeError("هذا الترخيص مسجل بالفعل.")
        conn.execute("BEGIN IMMEDIATE")
        try:
            conn.execute("INSERT INTO license_activations(license_id,installation_id,token,token_fingerprint,plan,plan_label,issued_at,expires_at,activated_at,customer_name,issuer_key_id,source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                (lid, expected_installation, token, fingerprint, plan, str(payload.get("planLabel") or plan)[:120], issued, expires, str(record.get("activatedAt") or utc_now()), str(payload.get("customerName") or "")[:160], str(record.get("issuerKeyId") or "bakry-issuer-p256-v1"), "signed-license-code"))
            conn.execute("INSERT INTO license_activation_history(license_id,installation_id,token_fingerprint,plan,issued_at,expires_at,activated_at,status) VALUES(?,?,?,?,?,?,?,?)",
                (lid, expected_installation, fingerprint, plan, issued, expires, str(record.get("activatedAt") or utc_now()), "renewed" if state["active_license_id"] else "accepted"))
            conn.execute("UPDATE license_runtime_state SET active_license_id=?,last_seen_utc=NULL,last_seen_hmac=NULL,updated_at=? WHERE singleton=1", (lid, utc_now()))
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK"); raise
        return {"saved": True, "licenseId": lid, "installationId": expected_installation, "databaseName": LICENSE_DATABASE_NAME}
