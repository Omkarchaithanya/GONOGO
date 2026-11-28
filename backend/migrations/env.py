from alembic import context
from sqlalchemy import create_engine

from backend.config import Settings
from backend.db import Base, connect_args, database_url

raw_url = context.config.attributes.get("database_url", Settings().database_url)
with create_engine(
    database_url(raw_url),
    **({} if raw_url.startswith("sqlite") else {"connect_args": connect_args(raw_url)}),
).connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
