import hashlib
import json
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone

from sqlalchemy import JSON, Integer, String, create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def uid() -> str:
    return str(uuid.uuid4())


def canonical(value):
    """Normalize values whose JSON form differs between storage engines.

    MySQL/TiDB JSON columns return integral floats (e.g. Flagsmith's
    ``rollout_percentage: 52.0``) as ints, which would otherwise change the
    approval fingerprint after a round-trip.
    """
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, dict):
        return {str(k): canonical(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [canonical(v) for v in value]
    return value


def digest(value) -> str:
    return hashlib.sha256(
        json.dumps(
            canonical(value), sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
        ).encode()
    ).hexdigest()


class Base(DeclarativeBase):
    pass


class Record(Base):
    """Versioned JSON documents keep the small sandbox schema migration-friendly."""

    __tablename__ = "records"
    id: Mapped[str] = mapped_column(String(255), primary_key=True)
    kind: Mapped[str] = mapped_column(String(64), index=True)
    data: Mapped[dict] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(Integer, default=1)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_type: Mapped[str] = mapped_column(String(128))
    details: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String(64), default=now)


def database_url(url: str) -> str:
    """Normalize a platform MySQL DSN for SQLAlchemy + PyMySQL.

    Managed DSNs carry Node-style ``?ssl={...}`` options that PyMySQL cannot
    parse; TLS is configured explicitly in ``connect_args`` instead.
    """
    if url.startswith("mysql://"):
        url = url.replace("mysql://", "mysql+pymysql://", 1)
    if url.startswith("mysql"):
        parsed = make_url(url)
        query = {k: v for k, v in parsed.query.items() if k not in {"ssl", "ssl-mode", "sslmode"}}
        url = parsed.set(query=query).render_as_string(hide_password=False)
    return url


def connect_args(url: str) -> dict:
    """Verified TLS for managed MySQL; plain local MySQL stays unencrypted."""
    parsed = make_url(url.replace("mysql://", "mysql+pymysql://", 1))
    host = parsed.host or ""
    if "ssl" in parsed.query or host not in {"localhost", "127.0.0.1", "::1", "mysql", "db"}:
        import certifi

        return {"ssl": {"ca": certifi.where()}, "connect_timeout": 15}
    return {"connect_timeout": 15}


class Store:
    def __init__(self, url):
        raw, url = url, database_url(url)
        if url.startswith("sqlite"):
            self.engine = create_engine(
                url, connect_args={"check_same_thread": False, "timeout": 20}
            )

            @event.listens_for(self.engine, "connect")
            def configure(connection, _):
                connection.execute("PRAGMA journal_mode=WAL")
                connection.execute("PRAGMA busy_timeout=20000")
        else:
            self.engine = create_engine(
                url,
                connect_args=connect_args(raw),
                pool_pre_ping=True,
                pool_recycle=240,
                pool_size=5,
                max_overflow=5,
            )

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

    def snapshot(self, kinds, keys, event_limit=100):
        """Read several kinds, keyed records and recent events in one session.

        Dashboard polling hits this every few seconds; one connection checkout
        and two queries keep it fast against a remote managed database.
        """
        from sqlalchemy import or_

        with self.sessions() as session:
            rows = (
                session.query(Record)
                .filter(or_(Record.kind.in_(list(kinds)), Record.id.in_(list(keys))))
                .all()
            )
            events = (
                session.query(AuditEvent).order_by(AuditEvent.id.desc()).limit(event_limit).all()
            )
            by_kind = {kind: [] for kind in kinds}
            by_key = {}
            for row in rows:
                if row.id in keys:
                    by_key[row.id] = dict(row.data)
                if row.kind in by_kind:
                    by_kind[row.kind].append(dict(row.data))
            for kind in by_kind:
                by_kind[kind].sort(key=lambda x: x.get("created_at", ""), reverse=True)
            return (
                by_kind,
                by_key,
                [
                    {"id": r.id, "event_type": r.event_type, "details": r.details, "created_at": r.created_at}
                    for r in events
                ],
            )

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
