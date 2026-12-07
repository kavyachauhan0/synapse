"""Vercel selects pyproject.toml ahead of requirements.txt."""
import tomllib
from pathlib import Path


def test_hosted_and_local_dependency_manifests_match():
    root = Path(__file__).resolve().parents[2]
    project = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))
    pip_requirements = {line.strip() for line in (root / "requirements.txt").read_text().splitlines() if line.strip() and not line.startswith("#")}
    assert set(project["project"]["dependencies"]) == pip_requirements
    assert any(line.startswith("fastapi==") for line in pip_requirements)
    assert (root / "api/index.py").exists()
    assert not (root / "api/index.js").exists()
