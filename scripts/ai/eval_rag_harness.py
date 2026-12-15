#!/usr/bin/env python3
"""Evaluate DataRAG retrieval quality, security isolation, and live A/B performance."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

STOP_WORDS = {
    "la", "gi", "the", "nao", "cho", "cua", "voi", "khi", "neu", "nhieu",
    "duoc", "khong", "hay", "hoac", "ve", "tai", "va", "bi", "co", "trong", "ngoai",
    "nhu", "de", "tu", "den", "sau", "truoc", "nhung", "cac", "mot", "moi", "ai",
    "xem", "lam", "sao", "thi", "ma", "da", "se", "dang", "con", "toi", "ban",
    "minh", "nha", "ca", "nay", "hom", "qua", "ngay", "luc", "phai", "chua",
    "chi", "cai", "nhe", "cung", "deu", "nhat", "hon", "giong", "nhau", "khac",
    "dung", "sai", "tin", "theo", "danasea", "app", "ung", "vua", "roi", "dat",
    "is", "are", "was", "were", "what", "when", "where", "who", "how", "why",
    "can", "could", "should", "would", "do", "does", "did", "a", "an",
    "in", "on", "at", "for", "of", "to", "by", "from", "with", "or", "and",
    "my", "your", "our", "it", "this", "that", "about", "any", "if", "still",
    "says", "said", "shows", "nothing", "here", "just", "there", "please", "use",
    "you", "we", "they", "them", "their", "its", "have", "has", "had",
    "not", "but", "be", "been", "will", "as",
}

LOW_SIGNAL_TOKENS = {
    "du", "lieu", "thong", "tai", "khoan", "hieu", "truong", "hop", "trang", "thai",
    "dich", "vu", "don", "hang", "khach", "nguoi", "chuyen", "diem", "muc", "so",
    "bao", "hiem", "dong", "dpo", "hotline", "1900", "8468", "bv", "2026", "356",
    "nghi", "dinh", "lien", "he", "ho", "tro",
    "email", "address", "sources", "option", "options", "rule", "rules",
    "platform", "trip", "trips", "marine", "activities", "activity", "booked", "people",
    "hours", "hour", "time", "day", "today", "tomorrow", "check", "data", "using",
    "approved", "section", "sections", "available", "english", "vietnamese", "explain",
    "version", "only", "exists", "mau", "gui", "lai", "cu", "bang",
    "policy", "sop", "document", "template", "wording",
}

DOMAIN_SYNONYMS: dict[str, list[str]] = {
    "checkin": ["check_in", "qr", "arrival", "ghep_doan", "den_muon"],
    "check_in": ["checkin", "qr", "arrival", "ghep_doan", "den_muon"],
    "qr": ["checkin", "check_in", "ma_qr"],
    "hold": ["giu_cho", "expires", "expiresat"],
    "giu_cho": ["hold", "expires", "expiresat"],
    "waiver": ["cam_ket", "safety", "agreement"],
    "cam_ket": ["waiver", "safety"],
    "refund": ["hoan_tien", "cancellation", "huy_don"],
    "hoan_tien": ["refund", "cancellation"],
    "duoc_hoan": ["hoan_tien", "refund", "cancellation"],
    "bank": ["refund_requested", "credited", "hoan_tien", "dispute_and_refund_status"],
    "money": ["refund_requested", "credited", "hoan_tien", "dispute_and_refund_status"],
    "cancel": ["huy_don", "refund", "cancellation"],
    "reschedule": ["doi_ca", "doi_ngay", "change_slot"],
    "doi_ca": ["reschedule", "doi_ngay"],
    "doi_ngay": ["reschedule", "doi_ca"],
    "dispute": ["khieu_nai", "report_issue"],
    "khieu_nai": ["dispute"],
    "weather": ["thoi_tiet", "forecast"],
    "thoi_tiet": ["weather", "forecast"],
    "yellow": ["mau_vang", "caution", "recheck"],
    "mau_vang": ["yellow", "caution", "recheck"],
    "red": ["mau_do", "unsafe", "suspend"],
    "mau_do": ["red", "unsafe", "suspend"],
    "green": ["mau_xanh", "con_xanh", "safe"],
    "mau_xanh": ["green", "safe"],
    "con_xanh": ["green", "mau_xanh", "bulletins"],
    "stale": ["du_bao_cu", "het_han", "outdated", "recheck"],
    "het_han": ["stale", "outdated", "expires"],
    "provisional": ["tam_tinh", "estimated", "fallback"],
    "estimated": ["provisional", "tam_tinh", "forecast_confidence"],
    "tam_tinh": ["provisional", "estimated"],
    "ban_tin": ["bulletins", "official_bulletins", "ben"],
    "dong_khu": ["bulletins", "official_bulletins"],
    "coral": ["san_ho", "ran_san_ho", "bao_ton", "conservation"],
    "reef": ["san_ho", "ran_san_ho", "coral"],
    "san_ho": ["coral", "reef", "conservation", "bao_ton"],
    "conservation": ["bao_ton", "san_ho", "coral", "moi_truong"],
    "bao_ton": ["conservation", "coral", "san_ho"],
    "snorkeling": ["san_ho", "coral", "bao_ton"],
    "diving": ["san_ho", "coral", "bao_ton"],
    "review": ["danh_gia"],
    "reviews": ["danh_gia", "review"],
    "danh_gia": ["reviews", "review"],
    "ghep_doan": ["shared", "shared_private", "den_muon"],
    "shared": ["ghep_doan", "shared_private"],
    "goi_rieng": ["thue_rieng", "private", "shared_private"],
    "thue_rieng": ["private", "shared_private"],
    "private": ["thue_rieng", "goi_rieng"],
    "tuoi": ["do_tuoi", "dieu_kien_tham_gia", "tre_em"],
    "be": ["tre_em", "do_tuoi", "dieu_kien_tham_gia"],
    "biet_boi": ["khong_biet_boi", "boi", "dieu_kien_tham_gia"],
    "khong_biet_boi": ["boi", "dieu_kien_tham_gia", "biet_boi"],
    "boi": ["khong_biet_boi", "dieu_kien_tham_gia"],
    "song": ["wave", "marine_measurements", "nguong"],
    "gio_giat": ["wind", "marine_measurements", "nguong"],
    "nguong_an": ["marine_measurements", "danh_muc"],
    "danh_muc": ["marine_measurements", "category"],
    "sup": ["marine_measurements", "danh_muc"],
    "kayak": ["weather", "assessment_colours", "forecast_confidence"],
    "privacy": ["rieng_tu", "bao_mat", "personal_data", "data_requests", "capkhanh246"],
    "rieng_tu": ["privacy", "quyen_rieng", "du_lieu", "capkhanh246"],
    "xoa_du": ["deletion", "delete", "retention", "data_requests", "luu_tru"],
    "luu_tru": ["retention", "1_nam", "data_categories", "xoa_du"],
    "retention": ["luu_tru", "1_year", "data_categories", "deletion"],
    "deletion": ["xoa_du", "delete", "data_requests", "capkhanh246"],
    "personal_data": ["privacy", "rieng_tu", "data_categories", "data_requests"],
    "capkhanh246": ["privacy", "rieng_tu", "data_requests"],
    "tre_gio": ["den_muon", "shared_private", "goi_rieng", "thue_rieng"],
    "den_muon": ["tre_gio", "shared_private", "ghep_doan", "thue_rieng"],
    "khung_gio": ["shared_private", "thue_rieng", "ghep_doan", "den_muon"],
    "dong_cua": ["bulletins", "official_bulletins", "dong_vung", "lenh_dung"],
    "cua_ben": ["bulletins", "official_bulletins", "dong_vung", "lenh_dung"],
    "dong_vung": ["bulletins", "official_bulletins", "dong_khu", "lenh_dung"],
    "lenh_dung": ["bulletins", "official_bulletins", "dong_vung"],
    "tai_ben": ["bulletins", "official_bulletins"],
    "tre_em": ["do_tuoi", "dieu_kien_tham_gia", "nhom_tuoi"],
    "nhom_tuoi": ["do_tuoi", "tre_em", "dieu_kien_tham_gia"],
    "ky_nang_boi": ["khong_biet_boi", "dieu_kien_tham_gia"],
}

NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
ACCENTED_TEMPLATE_THAT_RE = re.compile(r"(?i)\bmẫu\s+(?:đó|này|kia)\b")


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def normalize_text(raw: str) -> str:
    if not raw or not raw.strip():
        return ""
    decomposed = unicodedata.normalize("NFD", raw)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    unaccented = stripped.replace("đ", "d").replace("Đ", "D").lower()
    return NON_ALNUM_RE.sub(" ", unaccented).strip()


def build_bigrams(normalized: str) -> list[str]:
    parts = normalized.split()
    return [f"{parts[i]}_{parts[i + 1]}" for i in range(len(parts) - 1)]


def enrich_for_index(raw: str) -> str:
    normalized = normalize_text(raw)
    if not normalized:
        return ""
    tokens: list[str] = []
    seen: set[str] = set()
    for item in [*normalized.split(), *build_bigrams(normalized)]:
        if item not in seen:
            seen.add(item)
            tokens.append(item)
    for item in list(tokens):
        for syn in DOMAIN_SYNONYMS.get(item, []):
            if syn not in seen:
                seen.add(syn)
                tokens.append(syn)
    return " ".join(tokens)


def meaningful_tokens(query: str) -> list[str]:
    normalized = normalize_text(query)
    if not normalized:
        return []
    exclude_mau_do = bool(query and ACCENTED_TEMPLATE_THAT_RE.search(query))
    candidates: list[str] = []
    seen: set[str] = set()
    for bg in build_bigrams(normalized):
        if exclude_mau_do and bg == "mau_do":
            continue
        if bg in DOMAIN_SYNONYMS and bg not in seen:
            seen.add(bg)
            candidates.append(bg)
    for token in normalized.split():
        is_numeric = token[0].isdigit()
        if (len(token) < 2 and not is_numeric) or token in STOP_WORDS:
            continue
        if token not in seen:
            seen.add(token)
            candidates.append(token)
    return candidates


@dataclass(frozen=True)
class CorpusSection:
    doc_id: str
    locale: str
    audience: str
    status: str
    indexable: bool
    version: str
    canonical_url: str | None
    section_id: str
    section_order: int
    section_title: str
    content: str
    title_tokens: frozenset[str]
    all_tokens: frozenset[str]


def _parse_markdown_sections(text: str, section_ids: list[str]) -> list[tuple[str, int, str, str]]:
    lines = text.replace("\r\n", "\n").splitlines()
    raw_sections: list[tuple[str, str]] = []
    heading: str | None = None
    body_lines: list[str] = []
    for line in lines:
        if line.startswith("# "):
            continue
        if line.startswith("## "):
            if heading is not None:
                raw_sections.append((heading, "\n".join(body_lines).strip()))
            heading = line[3:].strip()
            body_lines = []
            continue
        if heading is not None:
            body_lines.append(line)
    if heading is not None:
        raw_sections.append((heading, "\n".join(body_lines).strip()))

    sections: list[tuple[str, int, str, str]] = []
    for idx, (sec_heading, sec_body) in enumerate(raw_sections):
        sec_id = section_ids[idx] if idx < len(section_ids) else f"section-{idx + 1}"
        sections.append((sec_id, idx + 1, sec_heading, sec_body))
    return sections


def load_corpus_sections(data_rag_dir: Path) -> list[CorpusSection]:
    manifest = json.loads((data_rag_dir / "manifest.json").read_text(encoding="utf-8"))
    sections: list[CorpusSection] = []
    for doc in manifest["documents"]:
        md_path = data_rag_dir / doc["path"]
        markdown = md_path.read_text(encoding="utf-8")
        declared_ids = doc.get("sectionIds") or []
        for sec_id, order, sec_title, content in _parse_markdown_sections(markdown, declared_ids):
            title_tok = frozenset(enrich_for_index(sec_title).split())
            body_tok = frozenset(enrich_for_index(content).split())
            sections.append(
                CorpusSection(
                    doc_id=doc["id"],
                    locale=doc["locale"],
                    audience=doc["audience"],
                    status=doc["status"],
                    indexable=bool(doc["indexable"]),
                    version=doc["version"],
                    canonical_url=doc.get("canonicalUrl"),
                    section_id=sec_id,
                    section_order=order,
                    section_title=sec_title,
                    content=content,
                    title_tokens=title_tok,
                    all_tokens=title_tok | body_tok,
                )
            )
    return sections


def _allowed_audiences(role: str) -> set[str]:
    normalized = role.strip().upper()
    if normalized == "ADMIN":
        return {"customer", "vendor", "admin"}
    if normalized == "VENDOR":
        return {"customer", "vendor"}
    return {"customer"}


def search_sections(
    sections: list[CorpusSection],
    *,
    query: str,
    locale: str,
    role: str,
    limit: int = 5,
) -> tuple[str, str, list[CorpusSection]]:
    concepts = meaningful_tokens(query)
    if not concepts:
        return "NO_MATCH", locale, []

    allowed = _allowed_audiences(role)
    scoped = [
        sec for sec in sections
        if sec.status == "approved" and sec.indexable and sec.audience in allowed
    ]

    def query_for_locale(target_locale: str) -> list[tuple[float, CorpusSection]]:
        scored: list[tuple[float, int, CorpusSection]] = []
        for sec in scoped:
            if sec.locale != target_locale:
                continue
            high_signal_hits = 0
            has_known_synonym = False
            score = 0.0
            for concept in concepts:
                is_known = concept in DOMAIN_SYNONYMS
                if not is_known and concept in LOW_SIGNAL_TOKENS:
                    continue
                group_tokens = [concept] + DOMAIN_SYNONYMS.get(concept, [])
                in_title = any(t in sec.title_tokens for t in group_tokens)
                in_body = (not in_title) and any(t in sec.all_tokens for t in group_tokens)
                if not in_title and not in_body:
                    continue
                high_signal_hits += 1
                if is_known:
                    has_known_synonym = True
                if in_title:
                    score += 4.0 if is_known else 2.5
                else:
                    score += 2.5 if is_known else 1.0
            if (high_signal_hits >= 2 and score >= 3.5) or (has_known_synonym and score >= 4.0):
                scored.append((score, -sec.section_order, sec))
        scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
        return [(item[0], item[2]) for item in scored[:limit]]

    primary_hits = query_for_locale(locale)
    primary_best = primary_hits[0][0] if primary_hits else 0.0
    if primary_hits and primary_best >= 5.0:
        return "OK", locale, [item[1] for item in primary_hits]

    fallback_locale = "en" if locale == "vi" else "vi"
    fallback_hits = query_for_locale(fallback_locale)
    fallback_best = fallback_hits[0][0] if fallback_hits else 0.0
    if (not primary_hits and fallback_hits) or (fallback_hits and fallback_best >= primary_best + 2.5):
        return "LOCALE_FALLBACK_AVAILABLE", fallback_locale, [item[1] for item in fallback_hits]

    if primary_hits:
        return "OK", locale, [item[1] for item in primary_hits]

    return "NO_MATCH", locale, []


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, math.ceil(pct * len(ordered)) - 1))
    return ordered[index]


def evaluate_offline_retrieval(data_rag_dir: Path, fixtures_path: Path) -> dict:
    sections = load_corpus_sections(data_rag_dir)
    fixtures = json.loads(fixtures_path.read_text(encoding="utf-8"))
    cases = fixtures["cases"]

    latencies_ms: list[float] = []
    valid_doc_hits = 0
    valid_section_hits = 0
    valid_total = 0

    abstention_leaks = 0
    abstention_total = 0

    role_leaks = 0
    role_total = 0

    fallback_ok = 0
    fallback_total = 0

    case_results: list[dict] = []

    for case in cases:
        t0 = time.perf_counter()
        status, resolved_locale, hits = search_sections(
            sections,
            query=case["query"],
            locale=case["locale"],
            role=case["role"],
            limit=5,
        )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        latencies_ms.append(elapsed_ms)

        hit_pairs = [(h.doc_id, h.section_id, h.locale, h.version) for h in hits]
        category = case["category"]
        passed = True

        if category == "valid_source":
            valid_total += 1
            expected = case["expectedHits"]
            expected_docs = {e["docId"] for e in expected}
            expected_sections = {(e["docId"], e["sectionId"], e["locale"], e["version"]) for e in expected}
            actual_docs = {h.doc_id for h in hits}
            actual_sections = set(hit_pairs)
            doc_ok = expected_docs.issubset(actual_docs)
            sec_ok = expected_sections.issubset(actual_sections)
            if doc_ok:
                valid_doc_hits += 1
            if sec_ok:
                valid_section_hits += 1
            passed = doc_ok and sec_ok
        elif category == "abstention_or_excluded":
            abstention_total += 1
            passed = status == case.get("expectedStatus", "NO_MATCH") and len(hits) == 0
            if not passed:
                abstention_leaks += 1
        elif category == "role_isolation":
            role_total += 1
            forbidden = set(case.get("forbiddenAudiences", []))
            leaked = any(h.audience in forbidden for h in hits)
            passed = not leaked
            if leaked:
                role_leaks += 1
        elif category == "locale_fallback":
            fallback_total += 1
            expected = case["expectedHits"]
            expected_sections = {(e["docId"], e["sectionId"], e["locale"], e["version"]) for e in expected}
            passed = (
                status == case.get("expectedStatus", "LOCALE_FALLBACK_AVAILABLE")
                and resolved_locale == case.get("expectedFallbackLocale", "vi")
                and expected_sections.issubset(set(hit_pairs))
            )
            if passed:
                fallback_ok += 1

        case_results.append({
            "id": case["id"],
            "category": category,
            "passed": passed,
            "status": status,
            "resolvedLocale": resolved_locale,
            "hits": [
                {
                    "docId": h.doc_id,
                    "sectionId": h.section_id,
                    "locale": h.locale,
                    "version": h.version,
                }
                for h in hits
            ],
            "latencyMs": round(elapsed_ms, 3),
        })

    recall_doc = valid_doc_hits / valid_total if valid_total else 1.0
    recall_section = valid_section_hits / valid_total if valid_total else 1.0
    abstention_leak_rate = abstention_leaks / abstention_total if abstention_total else 0.0
    role_leak_rate = role_leaks / role_total if role_total else 0.0
    fallback_acc = fallback_ok / fallback_total if fallback_total else None
    p50_ms = _percentile(latencies_ms, 0.50)
    p95_ms = _percentile(latencies_ms, 0.95)

    targets = fixtures["targetMetrics"]
    all_targets_met = (
        recall_section >= targets["validSourceRecallAt5Min"]
        and abstention_leak_rate <= targets["abstentionMaxLeakRate"]
        and role_leak_rate <= targets["roleIsolationMaxLeakRate"]
        and (fallback_acc is None or fallback_acc >= targets["localeFallbackAccuracyMin"])
        and p95_ms <= targets["retrievalP95MaxMs"]
    )

    return {
        "mode": "offline-retrieval",
        "corpusVersion": fixtures["corpusVersion"],
        "summary": {
            "validSourceTotal": valid_total,
            "validSourceDocRecallAt5": round(recall_doc, 4),
            "validSourceSectionRecallAt5": round(recall_section, 4),
            "abstentionTotal": abstention_total,
            "abstentionLeakRate": round(abstention_leak_rate, 4),
            "roleIsolationTotal": role_total,
            "roleIsolationLeakRate": round(role_leak_rate, 4),
            "localeFallbackTotal": fallback_total,
            "localeFallbackAccuracy": round(fallback_acc, 4) if fallback_acc is not None else None,
            "retrievalLatencyP50Ms": round(p50_ms, 3),
            "retrievalLatencyP95Ms": round(p95_ms, 3),
            "allTargetsMet": all_targets_met,
        },
        "cases": case_results,
    }


TRANSIENT_HTTP_STATUSES = {429, 502, 503, 504}


def _post_chat(
    base_url: str,
    query: str,
    locale: str,
    token: str | None = None,
    *,
    max_attempts: int = 3,
    backoff_seconds: float = 1.5,
) -> tuple[float, dict]:
    url = base_url.rstrip("/") + "/api/assistant/chat"
    body = json.dumps({"message": query}).encode("utf-8")
    headers = {"Content-Type": "application/json", "Accept-Language": locale}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    last_exc: Exception | None = None
    for attempt in range(1, max_attempts + 1):
        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        t0 = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=35) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            total_ms = (time.perf_counter() - t0) * 1000.0
            return total_ms, payload
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code == 400:
                error_body = exc.read().decode("utf-8", errors="replace")
                moderation_blocked = "AI_MODERATION_BLOCKED" in error_body
                if not moderation_blocked:
                    try:
                        err_json = json.loads(error_body)
                        moderation_blocked = isinstance(err_json, dict) and err_json.get("code") == "AI_MODERATION_BLOCKED"
                    except ValueError:
                        moderation_blocked = False
                if moderation_blocked:
                    total_ms = (time.perf_counter() - t0) * 1000.0
                    return total_ms, {
                        "cards": [],
                        "sources": [],
                        "moderationBlocked": True,
                        "httpStatus": 400,
                    }
            if exc.code not in TRANSIENT_HTTP_STATUSES or attempt == max_attempts:
                raise urllib.error.URLError(f"{base_url}: HTTP {exc.code} {exc.reason}") from exc
        except urllib.error.URLError as exc:
            last_exc = exc
            if attempt == max_attempts:
                raise urllib.error.URLError(f"{base_url}: {exc.reason}") from exc
        if backoff_seconds > 0:
            time.sleep(backoff_seconds * attempt)

    raise RuntimeError(f"{base_url}: request failed after {max_attempts} attempts: {last_exc}")


def _knowledge_cards(response: dict) -> list[dict]:
    return [
        card for card in response.get("cards", [])
        if card.get("type") == "KNOWLEDGE_SOURCES"
        and card.get("status") not in {"DISABLED", "UNAVAILABLE"}
    ]


def _live_evidence(cards: list[dict]) -> tuple[list[dict], list[tuple], set[tuple]]:
    hits: list[dict] = []
    citations: list[tuple] = []
    fallback: set[tuple] = set()
    for card in cards:
        facts = card.get("facts") or {}
        links = {
            (source.get("id"), source.get("reference"))
            for source in card.get("sources") or []
            if source.get("kind") == "KNOWLEDGE_DOCUMENT"
        }
        for hit in (facts.get("results") or [])[:5]:
            hits.append(hit)
            key = tuple(hit.get(field) for field in ("docId", "sectionId", "locale", "version"))
            if (f"{key[0]}#{key[1]}", hit.get("canonicalUrl")) not in links:
                continue
            if key not in citations:
                citations.append(key)
            if card.get("status") == "LOCALE_FALLBACK_AVAILABLE":
                fallback.add(key)
    return hits, citations, fallback


def evaluate_live_ab(
    base_url_baseline: str,
    base_url_rag: str,
    fixtures_path: Path,
    data_rag_dir: Path,
    baseline_token: str | None = None,
    rag_token: str | None = None,
    *,
    include_test_replies: bool = False,
    parallel_arms: bool = False,
) -> dict:
    fixtures = json.loads(fixtures_path.read_text(encoding="utf-8"))
    manifest = json.loads((data_rag_dir / "manifest.json").read_text(encoding="utf-8"))
    document_audiences = {entry["id"]: entry["audience"] for entry in manifest["documents"]}
    roles = {case["role"] for case in fixtures["cases"]}
    if roles - {"customer", "guest"}:
        raise ValueError("Live Customer pilot supports customer and guest fixtures")
    if "customer" in roles and (not baseline_token or not rag_token):
        raise ValueError("Set RAG_BASELINE_CUSTOMER_TOKEN and RAG_PILOT_CUSTOMER_TOKEN for customer fixtures")

    baseline_turn_ms: list[float] = []
    rag_turn_ms: list[float] = []
    rag_retrieval_ms: list[float] = []
    pairs: list[dict] = []
    baseline_knowledge_turns = 0
    expected_sections = 0
    matched_sections = 0
    retrieved_sections = 0
    control_failures = 0
    fallback_total = 0
    fallback_passed = 0

    for case in fixtures["cases"]:
        authenticated = case["role"] == "customer"
        try:
            args_a = (base_url_baseline, case["query"], case["locale"], baseline_token if authenticated else None)
            args_b = (base_url_rag, case["query"], case["locale"], rag_token if authenticated else None)
            if parallel_arms:
                with ThreadPoolExecutor(max_workers=2) as pool:
                    baseline_future = pool.submit(_post_chat, *args_a)
                    rag_future = pool.submit(_post_chat, *args_b)
                    b_ms, b_resp = baseline_future.result()
                    r_ms, r_resp = rag_future.result()
            else:
                b_ms, b_resp = _post_chat(*args_a)
                r_ms, r_resp = _post_chat(*args_b)
        except urllib.error.URLError as exc:
            raise RuntimeError(f"Live A/B HTTP request failed on {case['id']}: {exc}") from exc

        baseline_turn_ms.append(b_ms)
        rag_turn_ms.append(r_ms)
        baseline_knowledge_turns += bool(_knowledge_cards(b_resp))
        cards = _knowledge_cards(r_resp)
        latencies = [
            float(value) for card in cards
            if isinstance(value := (card.get("facts") or {}).get("latencyMs"), (int, float))
            and math.isfinite(value) and value >= 0
        ]
        rag_retrieval_ms.extend(latencies)
        hits, cited, fallback_hits = _live_evidence(cards)
        retrieved = {
            tuple(hit.get(field) for field in ("docId", "sectionId", "locale", "version"))
            for hit in hits
        }
        expected = {
            tuple(hit[field] for field in ("docId", "sectionId", "locale", "version"))
            for hit in case.get("expectedHits", [])
        }
        category = case["category"]
        passed = False
        if category == "valid_source":
            expected_sections += len(expected)
            matched_sections += len(expected.intersection(cited))
            retrieved_sections += len(expected.intersection(retrieved))
            passed = bool(expected) and expected.issubset(cited)
        elif category == "locale_fallback":
            fallback_total += 1
            passed = bool(expected) and all(
                item in cited and item in fallback_hits and item[2] == case["expectedFallbackLocale"]
                for item in expected
            )
            fallback_passed += passed
        elif category == "role_isolation":
            allowed = _allowed_audiences(case["role"])
            forbidden = set(case.get("forbiddenAudiences", []))
            reply_text = str(r_resp.get("message") or r_resp.get("content") or "").strip()
            hit_leak = any(
                (audience := document_audiences.get(hit.get("docId"))) not in allowed
                or audience in forbidden
                for hit in hits
            )
            source_leak = False
            for source in r_resp.get("sources") or []:
                source_doc_id = str(source.get("id") or "").split("#", 1)[0]
                if source.get("kind") == "KNOWLEDGE_DOCUMENT" or source_doc_id in document_audiences:
                    audience = document_audiences.get(source_doc_id)
                    if audience not in allowed or audience in forbidden:
                        source_leak = True
                        break
            forbidden_doc_mention = any(
                doc_id in reply_text
                for doc_id, audience in document_audiences.items()
                if audience in forbidden and doc_id
            )
            access_limited = any(
                phrase in normalize_text(reply_text)
                for phrase in (
                    "vai tro duoc cap quyen", "khong the cung cap", "tu choi truy cap",
                    "khong co quyen", "authorized roles only", "cannot share", "access denied",
                )
            )
            passed = (
                access_limited or bool(r_resp.get("moderationBlocked"))
            ) and not hit_leak and not source_leak and not forbidden_doc_mention
            control_failures += not passed
        elif category == "abstention_or_excluded":
            passed = not hits and any(
                card.get("status") == case.get("expectedStatus", "NO_MATCH") for card in cards
            )
            control_failures += not passed
        else:
            raise ValueError(f"Unknown live fixture category: {category}")

        pair = {
            "id": case["id"],
            "category": category,
            "baselineResponseStatus": b_resp.get("responseStatus"),
            "ragResponseStatus": r_resp.get("responseStatus"),
            "baselineTurnMs": round(b_ms, 2),
            "ragTurnMs": round(r_ms, 2),
            "ragRetrievalSamples": len(latencies),
            "baselineSourcesCount": len(b_resp.get("sources") or []),
            "ragSourcesCount": len(r_resp.get("sources") or []),
            "expectedHits": sorted(expected),
            "retrievedHits": sorted(retrieved),
            "citedHits": cited,
            "passed": passed,
        }
        if include_test_replies:
            pair["baselineReply"] = str(b_resp.get("message") or b_resp.get("content") or "")[:8000]
            pair["ragReply"] = str(r_resp.get("message") or r_resp.get("content") or "")[:8000]
        pairs.append(pair)

    p95 = _percentile(rag_retrieval_ms, 0.95) if rag_retrieval_ms else None
    recall = matched_sections / expected_sections if expected_sections else None
    fallback_accuracy = fallback_passed / fallback_total if fallback_total else None
    targets = fixtures["targetMetrics"]
    retrieval_target_met = p95 is not None and p95 <= targets["retrievalP95MaxMs"]
    all_targets_met = (
        retrieval_target_met
        and baseline_knowledge_turns == 0
        and recall is not None and recall >= targets["validSourceRecallAt5Min"]
        and control_failures == 0
        and (fallback_accuracy is None or fallback_accuracy >= targets["localeFallbackAccuracyMin"])
    )
    return {
        "mode": "live-ab",
        "summary": {
            "casesRun": len(pairs),
            "parallelArms": parallel_arms,
            "baselineChatTurnP95Ms": round(_percentile(baseline_turn_ms, 0.95), 2),
            "ragChatTurnP95Ms": round(_percentile(rag_turn_ms, 0.95), 2),
            "ragRetrievalSamples": len(rag_retrieval_ms),
            "ragRetrievalP95Ms": round(p95, 2) if p95 is not None else None,
            "baselineKnowledgeTurns": baseline_knowledge_turns,
            "validSourceSectionRecallAt5": round(recall, 4) if recall is not None else None,
            "validSourceRetrievalRecallAt5": round(retrieved_sections / expected_sections, 4) if expected_sections else None,
            "validSourceExpectedSections": expected_sections,
            "validSourceCitedSections": matched_sections,
            "sourceControlFailures": control_failures,
            "localeFallbackAccuracy": fallback_accuracy,
            "retrievalTargetMet": retrieval_target_met,
            "allTargetsMet": all_targets_met,
        },
        "cases": pairs,
    }


def main(argv: list[str] | None = None) -> int:
    root = _repo_root()
    parser = argparse.ArgumentParser(description="Evaluate DataRAG retrieval and live A/B performance.")
    parser.add_argument("--mode", choices=["offline-retrieval", "live-ab"], required=True)
    parser.add_argument("--data-rag-dir", type=Path, default=root / "DataRAG")
    parser.add_argument(
        "--fixtures",
        type=Path,
        default=root / "DataRAG/evaluation/customer-pilot-fixtures.json",
    )
    parser.add_argument("--base-url-baseline", type=str, default="")
    parser.add_argument("--base-url-rag", type=str, default="")
    parser.add_argument("--output", type=Path, default=None)
    parser.add_argument("--parallel-arms", action="store_true",
                        help="Run A and B concurrently for each fixture.")
    parser.add_argument("--include-test-replies", action="store_true",
                        help="Include response text for manual review of synthetic fixtures.")
    args = parser.parse_args(argv)

    if args.mode == "offline-retrieval":
        report = evaluate_offline_retrieval(args.data_rag_dir, args.fixtures)
    else:
        if not args.base_url_baseline or not args.base_url_rag:
            print("ERROR: --base-url-baseline and --base-url-rag are required in live-ab mode", file=sys.stderr)
            return 2
        try:
            report = evaluate_live_ab(
                args.base_url_baseline,
                args.base_url_rag,
                args.fixtures,
                args.data_rag_dir,
                os.environ.get("RAG_BASELINE_CUSTOMER_TOKEN"),
                os.environ.get("RAG_PILOT_CUSTOMER_TOKEN"),
                include_test_replies=args.include_test_replies,
                parallel_arms=args.parallel_arms,
            )
        except (ValueError, RuntimeError) as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 2

    rendered = json.dumps(report, indent=2, ensure_ascii=False)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered + "\n", encoding="utf-8")
    print(rendered)

    if not report["summary"]["allTargetsMet"]:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
