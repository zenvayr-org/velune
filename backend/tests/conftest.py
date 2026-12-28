import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))


def get_test_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        from app.config import get_settings

        url = get_settings().test_database_url
    if not url:
        pytest.skip("TEST_DATABASE_URL not set — disposable database required")
    return url


def alembic(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-m", "alembic", "-x", f"db_url={get_test_url()}", *args],
        cwd=BACKEND, capture_output=True, text=True, timeout=300,
    )


@pytest.fixture(scope="session", autouse=True)
def migrated_empty_db():
    """Migrate the disposable DB from empty (downgrade first if a prior run left it)."""
    alembic("downgrade", "base")
    result = alembic("upgrade", "head")
    assert result.returncode == 0, result.stdout + result.stderr
    yield
