#!/usr/bin/env python3
"""Export a trimmed OpenAPI snapshot for the Phase 7.1 contract check.

Run from the repo root with the backend venv:
    backend/.venv/bin/python scripts/export_openapi.py
Writes lib/api/openapi-contract.json (paths/methods/parameters and schema
property names only — no examples, no secrets). Review the diff before
committing: removed routes/fields are contract drift.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.main import app  # noqa: E402

spec = app.openapi()
trimmed = {
    "openapi": spec.get("openapi"),
    "info": {"title": spec["info"]["title"],
             "version": spec["info"]["version"]},
    "paths": {
        path: {
            method: {
                "parameters": [
                    {"name": p["name"], "in": p["in"]}
                    for p in op.get("parameters", [])
                ],
                "responses": sorted(op.get("responses", {}).keys()),
            }
            for method, op in methods.items()
        }
        for path, methods in sorted(spec["paths"].items())
    },
    "components": {
        "schemas": {
            name: {"properties": {
                prop: {"type": (schema.get("type")
                                or ("$ref" if "$ref" in schema else "any"))}
                for prop, schema in sorted(
                    definition.get("properties", {}).items())
            }}
            for name, definition in sorted(
                spec.get("components", {}).get("schemas", {}).items())
        }
    },
}
out = ROOT / "lib" / "api" / "openapi-contract.json"
out.write_text(json.dumps(trimmed, indent=1) + "\n")
print(f"wrote {out} ({len(trimmed['paths'])} paths, "
      f"{len(trimmed['components']['schemas'])} schemas)")
