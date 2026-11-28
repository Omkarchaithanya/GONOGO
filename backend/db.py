import hashlib
import json
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone

from sqlalchemy import JSON, Integer, String, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def uid() -> str:
    return str(uuid.uuid4())


def digest(value) -> str:
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
    ).hexdigest()


class Base(DeclarativeBase):
    pass


class Record(Base):
    """Versioned JSON documents keep the small sandbox schema migration-friendly."""

    __tablename__ = "records"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    kind: Mapped[str] = mapped_column(String, index=True)
    data: Mapped[dict] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(Integer, default=1)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_type: Mapped[str] = mapped_column(String)
    details: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String, default=now)


class Store:
    def __init__(self, url):
        self.engine = create_engine(url, connect_args={"check_same_thread": False, "timeout": 20})

        @event.listens_for(self.engine, "connect")
        def configure(connection, _):
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute("PRAGMA busy_timeout=20000")

        self.sessions = sessionmaker(self.engine, expire_on_commit=False)

    @contextmanager
    def transaction(self):
        with self.sessions.begin() as session:
            yield session

    def get(self, key):
        with self.sessions() as session:
            row = session.get(Record, key)
            return dict(row.data) if row else None

    def put(self, kind, key, data):
        with self.transaction() as session:
            row = session.get(Record, key)
            if row:
                row.data = dict(data)
                row.version += 1
            else:
                session.add(Record(id=key, kind=kind, data=dict(data)))
        return data

    def list(self, kind):
        with self.sessions() as session:
            rows = session.query(Record).filter_by(kind=kind).all()
            return sorted([dict(r.data) for r in rows], key=lambda x: x.get("created_at", ""), reverse=True)

    def audit(self, event_type, **details):
        with self.transaction() as session:
            session.add(AuditEvent(event_type=event_type, details=details))

    def events(self, limit=100):
        with self.sessions() as session:
            rows = session.query(AuditEvent).order_by(AuditEvent.id.desc()).limit(limit).all()
            return [
                {"id": r.id, "event_type": r.event_type, "details": r.details, "created_at": r.created_at}
                for r in rows
            ]

    def events_after(self, event_id=0, limit=100):
        """Return persisted events after an SSE cursor in delivery order."""
        with self.sessions() as session:
            rows = (
                session.query(AuditEvent)
                .filter(AuditEvent.id > max(0, int(event_id)))
                .order_by(AuditEvent.id.asc())
                .limit(max(1, min(int(limit), 500)))
                .all()
            )
            return [
                {"id": r.id, "event_type": r.event_type, "details": r.details, "created_at": r.created_at}
                for r in rows
            ]

    def claim(self, key):
        # SQLite serializes this conditional UPDATE. Exactly one caller wins.
        with self.transaction() as session:
            row = session.get(Record, key)
            if not row or row.data.get("status") != "PENDING":
                return False
            data = {**row.data, "status": "EXECUTING"}
            return (
                session.query(Record)
                .filter_by(id=key, version=row.version)
                .update({Record.data: data, Record.version: row.version + 1})
                == 1
            )
