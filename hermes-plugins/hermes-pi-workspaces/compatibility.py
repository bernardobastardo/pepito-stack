"""Compatibility readers for legacy Pi/vstack workspace records."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .config import LEGACY_KEY_MAP, normalize_keys, read_settings_file
from .workspace_manager import METADATA_FILE, parse_metadata_text


class LegacyWorkspaceReader:
    def read_metadata(self, task_workspace: Path) -> dict[str, Any]:
        target = task_workspace / METADATA_FILE
        metadata = parse_metadata_text(target.read_text(encoding="utf8"), target)
        diagnostics = deprecation_diagnostics(metadata)
        metadata.setdefault("compatibility", {})
        metadata["compatibility"].setdefault("source", "legacy-or-compatible")
        metadata["compatibility"].setdefault("diagnostics", diagnostics)
        return metadata

    def try_read_metadata(self, task_workspace: Path) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
        try:
            metadata = self.read_metadata(task_workspace)
        except Exception as exc:
            return None, [{"source": "compatibility", "message": str(exc), "path": str(task_workspace)}]
        return metadata, metadata.get("compatibility", {}).get("diagnostics", [])


def read_legacy_settings(path: Path) -> dict[str, Any]:
    raw = read_settings_file(path)
    normalized, diagnostics = normalize_keys(raw, str(path))
    return {"settings": normalized, "diagnostics": [diag.to_dict() for diag in diagnostics if diag.compatibility or diag.key in LEGACY_KEY_MAP]}


def deprecation_diagnostics(metadata: dict[str, Any]) -> list[dict[str, Any]]:
    diagnostics = [
        {
            "source": "compatibility",
            "message": "Hermes now owns Pi workspace orchestration; Pi workspace extension metadata is compatibility/read-only evidence during migration.",
        }
    ]
    if metadata.get("kind") != "pepito-workspace":
        diagnostics.append({"source": "compatibility", "message": "metadata kind is not pepito-workspace; control actions may be unavailable"})
    if metadata.get("schemaVersion") not in {1, "1"}:
        diagnostics.append({"source": "compatibility", "message": "metadata schema version is not explicitly compatible"})
    return diagnostics
