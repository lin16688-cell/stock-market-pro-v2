"""ASGI entrypoint for uvicorn (isolated from create_app factory so pytest never touches prod DuckDB)."""

from .main import create_app

app = create_app()
