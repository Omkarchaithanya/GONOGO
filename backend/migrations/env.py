from alembic import context
from sqlalchemy import create_engine

from backend.config import Settings
from backend.db import Base

with create_engine(
    context.config.attributes.get("database_url", Settings().database_url)
).connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
