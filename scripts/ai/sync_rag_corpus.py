#!/usr/bin/env python3
"""Validate DataRAG corpus metadata and bundle it cleanly into backend resources."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

HEADING_H2_PATTERN = re.compile(r"^##\s+\S", re.MULTILINE)
SECTION_ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
CHECKSUM_FILENAME = ".corpus-checksums.json"
ALLOWED_STATUSES = {"draft", "approved", "revoked"}


class CorpusValidationError(ValueError):
    """Raised when DataRAG manifest or markdown files violate packaging invariants."""


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _resolve_safe_relative(base_dir: Path, raw_path: str) -> Path:
    if not isinstance(raw_path, str) or not raw_path.strip():
        raise CorpusValidationError("Document path must be a non-empty relative string")
    rel = Path(raw_path)
    if rel.is_absolute() or ".." in rel.parts:
        raise CorpusValidationError(f"Unsafe document path outside corpus root: {raw_path}")
    resolved = (base_dir / rel).resolve()
    base_resolved = base_dir.resolve()
    if resolved != base_resolved and base_resolved not in resolved.parents:
        raise CorpusValidationError(f"Escaped corpus root path: {raw_path}")
    return resolved


def validate_and_collect(source_dir: Path) -> tuple[dict, dict[str, bytes]]:
    manifest_path = source_dir / "manifest.json"
    if not manifest_path.is_file():
        raise CorpusValidationError(f"Missing manifest.json in {source_dir}")

    manifest_bytes = manifest_path.read_bytes()
    try:
        manifest = json.loads(manifest_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise CorpusValidationError(f"Invalid UTF-8/JSON in manifest.json: {exc}") from exc

    corpus_version = manifest.get("corpusVersion")
    if not isinstance(corpus_version, str) or not corpus_version.strip():
        raise CorpusValidationError("manifest.json must declare a non-blank corpusVersion")

    documents = manifest.get("documents")
    if not isinstance(documents, list) or not documents:
        raise CorpusValidationError("manifest.json must contain a non-empty documents array")

    seen_keys: set[tuple[str, str]] = set()
    files_to_bundle: dict[str, bytes] = {"manifest.json": manifest_bytes}

    for entry in documents:
        if not isinstance(entry, dict):
            raise CorpusValidationError("Each manifest document entry must be an object")

        doc_id = entry.get("id")
        locale = entry.get("locale")
        audience = entry.get("audience")
        status = entry.get("status")
        indexable = entry.get("indexable")
        rel_path = entry.get("path")

        if not isinstance(doc_id, str) or not doc_id.strip():
            raise CorpusValidationError("Manifest entry is missing id")
        if not isinstance(locale, str) or locale not in {"vi", "en"}:
            raise CorpusValidationError(f"{doc_id}: invalid locale {locale!r}")
        if status not in ALLOWED_STATUSES:
            raise CorpusValidationError(f"{doc_id} ({locale}): invalid status {status!r}")
        if not isinstance(indexable, bool):
            raise CorpusValidationError(f"{doc_id} ({locale}): indexable must be boolean")

        key = (doc_id, locale)
        if key in seen_keys:
            raise CorpusValidationError(f"Duplicate manifest entry for (id, locale)={key}")
        seen_keys.add(key)

        doc_file = _resolve_safe_relative(source_dir, str(rel_path or ""))
        if not doc_file.is_file():
            raise CorpusValidationError(f"Referenced corpus file not found: {rel_path}")
        raw_bytes = doc_file.read_bytes()
        try:
            text = raw_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise CorpusValidationError(f"Non-UTF8 corpus markdown file: {rel_path}") from exc

        rel_posix = Path(rel_path).as_posix()
        files_to_bundle[rel_posix] = raw_bytes

        h2_matches = HEADING_H2_PATTERN.findall(text)
        if indexable:
            if status != "approved":
                raise CorpusValidationError(
                    f"Indexable document {doc_id} ({locale}) must have status='approved', got {status!r}"
                )
            effective_from = entry.get("effectiveFrom")
            if not isinstance(effective_from, str) or not effective_from.strip():
                raise CorpusValidationError(
                    f"Indexable document {doc_id} ({locale}) must declare effectiveFrom"
                )
            canonical_url = entry.get("canonicalUrl")
            if not isinstance(canonical_url, str) or not canonical_url.strip():
                raise CorpusValidationError(
                    f"Indexable document {doc_id} ({locale}) must declare canonicalUrl"
                )
            if audience == "customer" and not canonical_url.startswith("/policy/"):
                raise CorpusValidationError(
                    f"Customer indexable document {doc_id} ({locale}) canonicalUrl must start with '/policy/'"
                )
            section_ids = entry.get("sectionIds")
            if not isinstance(section_ids, list) or not section_ids:
                raise CorpusValidationError(
                    f"Indexable document {doc_id} ({locale}) must declare non-empty sectionIds"
                )
            if len(section_ids) != len(h2_matches):
                raise CorpusValidationError(
                    f"{doc_id} ({locale}): sectionIds count ({len(section_ids)}) "
                    f"does not match markdown ## headings ({len(h2_matches)})"
                )
            for section_id in section_ids:
                if not isinstance(section_id, str) or not SECTION_ID_PATTERN.match(section_id):
                    raise CorpusValidationError(
                        f"{doc_id} ({locale}): invalid sectionId {section_id!r}"
                    )
            if len(set(section_ids)) != len(section_ids):
                raise CorpusValidationError(f"{doc_id} ({locale}): duplicate sectionIds found")

    return manifest, files_to_bundle


def compute_checksums(manifest: dict, files_to_bundle: dict[str, bytes]) -> dict:
    return {
        "schemaVersion": 1,
        "corpusVersion": manifest["corpusVersion"],
        "files": {
            rel: _sha256_bytes(files_to_bundle[rel])
            for rel in sorted(files_to_bundle)
        },
    }


def sync_corpus(source_dir: Path, target_dir: Path) -> dict:
    manifest, files_to_bundle = validate_and_collect(source_dir)
    target_dir.mkdir(parents=True, exist_ok=True)

    expected_paths = set(files_to_bundle.keys()) | {CHECKSUM_FILENAME}
    for existing in list(target_dir.rglob("*")):
        if existing.is_file():
            rel = existing.relative_to(target_dir).as_posix()
            if rel not in expected_paths:
                existing.unlink()

    for rel, content in files_to_bundle.items():
        dest = _resolve_safe_relative(target_dir, rel)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(content)

    # Prune empty directories left behind by removed corpus files.
    for directory in sorted((p for p in target_dir.rglob("*") if p.is_dir()), reverse=True):
        if not any(directory.iterdir()):
            shutil.rmtree(directory)

    checksums = compute_checksums(manifest, files_to_bundle)
    checksum_bytes = (json.dumps(checksums, indent=2, sort_keys=False) + "\n").encode("utf-8")
    (target_dir / CHECKSUM_FILENAME).write_bytes(checksum_bytes)
    return checksums


def verify_corpus_sync(source_dir: Path, target_dir: Path) -> tuple[bool, list[str]]:
    manifest, files_to_bundle = validate_and_collect(source_dir)
    expected = compute_checksums(manifest, files_to_bundle)
    errors: list[str] = []

    if not target_dir.is_dir():
        return False, [f"Target directory missing: {target_dir}"]

    checksum_path = target_dir / CHECKSUM_FILENAME
    if not checksum_path.is_file():
        errors.append(f"Missing checksum file: {checksum_path}")
    else:
        try:
            recorded = json.loads(checksum_path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            errors.append(f"Invalid checksum file: {exc}")
        else:
            if recorded != expected:
                errors.append("Bundled .corpus-checksums.json does not match DataRAG source")

    actual_files = {
        p.relative_to(target_dir).as_posix()
        for p in target_dir.rglob("*")
        if p.is_file() and p.name != CHECKSUM_FILENAME
    }
    expected_files = set(files_to_bundle.keys())
    for extra in sorted(actual_files - expected_files):
        errors.append(f"Stale bundled file present: {extra}")
    for missing in sorted(expected_files - actual_files):
        errors.append(f"Missing bundled file: {missing}")

    for rel, source_bytes in sorted(files_to_bundle.items()):
        dest = target_dir / rel
        if dest.is_file() and _sha256_bytes(dest.read_bytes()) != _sha256_bytes(source_bytes):
            errors.append(f"Content mismatch for bundled file: {rel}")

    return len(errors) == 0, errors


def main(argv: list[str] | None = None) -> int:
    root = _repo_root()
    parser = argparse.ArgumentParser(description="Bundle and verify DataRAG corpus for backend.")
    parser.add_argument(
        "--source-dir",
        type=Path,
        default=root / "DataRAG",
        help="Path to DataRAG source directory (default: DataRAG/)",
    )
    parser.add_argument(
        "--target-dir",
        type=Path,
        default=root / "backend/src/main/resources/rag",
        help="Path to backend bundled rag resources directory",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify bundled resources match source DataRAG without modifying files",
    )
    args = parser.parse_args(argv)

    try:
        if args.check:
            ok, errors = verify_corpus_sync(args.source_dir, args.target_dir)
            if not ok:
                for err in errors:
                    print(f"ERROR: {err}", file=sys.stderr)
                return 1
            print(f"OK: {args.target_dir} matches {args.source_dir}")
            return 0

        checksums = sync_corpus(args.source_dir, args.target_dir)
        print(
            f"Synced {len(checksums['files'])} files "
            f"(corpusVersion={checksums['corpusVersion']}) -> {args.target_dir}"
        )
        return 0
    except CorpusValidationError as exc:
        print(f"VALIDATION ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
