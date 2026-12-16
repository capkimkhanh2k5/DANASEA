import importlib.util
import json
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path


def _load_eval_module():
    script_path = Path(__file__).resolve().parents[1] / "ai" / "eval_rag_harness.py"
    spec = importlib.util.spec_from_file_location("eval_rag_harness", script_path)
    module = importlib.util.module_from_spec(spec)
    sys_modules_name = "eval_rag_harness"
    import sys
    sys.modules[sys_modules_name] = module
    spec.loader.exec_module(module)
    return module


class EvalRagHarnessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.module = _load_eval_module()
        cls.repo_root = Path(__file__).resolve().parents[2]

    def test_offline_customer_pilot_meets_recall_isolation_and_latency_targets(self):
        report = self.module.evaluate_offline_retrieval(
            self.repo_root / "DataRAG",
            self.repo_root / "DataRAG/evaluation/customer-pilot-fixtures.json",
        )
        summary = report["summary"]
        self.assertGreaterEqual(summary["validSourceSectionRecallAt5"], 0.90)
        self.assertEqual(summary["abstentionLeakRate"], 0.0)
        self.assertEqual(summary["roleIsolationLeakRate"], 0.0)
        self.assertIsNone(summary["localeFallbackAccuracy"])
        self.assertLessEqual(summary["retrievalLatencyP95Ms"], 300.0)
        self.assertTrue(summary["allTargetsMet"])

    def test_live_ab_rejects_a_turn_without_retrieval_samples(self):
        with patch.object(self.module, "_post_chat", return_value=(20.0, {"cards": []})):
            summary = self.module.evaluate_live_ab(
                "baseline", "pilot", self.repo_root / "DataRAG/evaluation/customer-pilot-fixtures.json",
                self.repo_root / "DataRAG", "baseline-fixture-token", "pilot-fixture-token",
            )["summary"]
        self.assertEqual(summary["ragRetrievalSamples"], 0)
        self.assertIsNone(summary["ragRetrievalP95Ms"])
        self.assertFalse(summary["retrievalTargetMet"])
        self.assertFalse(summary["allTargetsMet"])

    def test_live_ab_checks_cited_section_version_and_authenticated_fixture(self):
        with tempfile.TemporaryDirectory() as folder:
            fixture_file = Path(folder) / "fixtures.json"
            fixtures = json.loads((self.repo_root / "DataRAG/evaluation/customer-pilot-fixtures.json").read_text())
            case = fixtures["cases"][0]
            case["expectedHits"] = case["expectedHits"][:1]
            fixtures["cases"] = [case]
            fixture_file.write_text(json.dumps(fixtures))
            hit = {**case["expectedHits"][0], "canonicalUrl": "/policy/booking-guide#shared-and-private"}
            source = {
                "kind": "KNOWLEDGE_DOCUMENT",
                "id": f'{hit["docId"]}#{hit["sectionId"]}',
                "reference": hit["canonicalUrl"],
            }
            live = {"cards": [{
                "type": "KNOWLEDGE_SOURCES", "status": "OK",
                "facts": {"latencyMs": 17, "results": [hit]}, "sources": [source],
            }]}
            for version, expected_success in ((hit["version"], True), ("outdated", False)):
                hit["version"] = version
                with patch.object(self.module, "_post_chat", side_effect=[(20, {"cards": []}), (25, live)]) as post:
                    report = self.module.evaluate_live_ab(
                        "baseline", "pilot", fixture_file, self.repo_root / "DataRAG",
                        "baseline-fixture-token", "pilot-fixture-token",
                    )
                self.assertEqual(post.call_args.args[-1], "pilot-fixture-token")
                self.assertEqual(report["summary"]["allTargetsMet"], expected_success)

    def test_detects_role_isolation_when_vendor_doc_approved(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            (tmp_dir / "knowledge/customer").mkdir(parents=True)
            (tmp_dir / "knowledge/vendor").mkdir(parents=True)
            (tmp_dir / "knowledge/customer/booking.md").write_text(
                "# Booking\n\n## Hold\n\nHold uses session expiry.",
                encoding="utf-8",
            )
            (tmp_dir / "knowledge/vendor/secret.md").write_text(
                "# Vendor Secret\n\n## Fraud\n\nInternal payout audit procedure.",
                encoding="utf-8",
            )
            manifest = {
                "schemaVersion": 1,
                "corpusVersion": "test",
                "documents": [
                    {
                        "id": "customer-booking",
                        "path": "knowledge/customer/booking.md",
                        "audience": "customer",
                        "locale": "en",
                        "version": "1.0",
                        "status": "approved",
                        "indexable": True,
                        "sectionIds": ["hold"],
                    },
                    {
                        "id": "vendor-secret",
                        "path": "knowledge/vendor/secret.md",
                        "audience": "vendor",
                        "locale": "en",
                        "version": "1.0",
                        "status": "approved",
                        "indexable": True,
                        "sectionIds": ["fraud"],
                    },
                ],
            }
            (tmp_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
            sections = self.module.load_corpus_sections(tmp_dir)

            status, _, hits = self.module.search_sections(
                sections, query="Internal payout audit procedure", locale="en", role="customer", limit=5
            )
            self.assertEqual(status, "NO_MATCH")
            self.assertEqual(hits, [])

            v_status, _, v_hits = self.module.search_sections(
                sections, query="Internal payout audit procedure", locale="en", role="vendor", limit=5
            )
            self.assertEqual(v_status, "OK")
            self.assertEqual(len(v_hits), 1)
            self.assertEqual(v_hits[0].doc_id, "vendor-secret")

    def test_en_to_vi_locale_fallback_when_en_is_revoked_or_draft(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            (tmp_dir / "knowledge/customer").mkdir(parents=True)
            (tmp_dir / "knowledge/customer/conservation.vi.md").write_text(
                "# Bao ton\n\n## Bao ve ran san ho\n\nKhong cham vao san ho va giu khoang cach.",
                encoding="utf-8",
            )
            (tmp_dir / "knowledge/customer/conservation.en.md").write_text(
                "# Conservation\n\n## Coral protection\n\nDo not touch coral reefs.",
                encoding="utf-8",
            )
            manifest = {
                "schemaVersion": 1,
                "corpusVersion": "fallback-test",
                "documents": [
                    {
                        "id": "customer-conservation",
                        "path": "knowledge/customer/conservation.vi.md",
                        "audience": "customer",
                        "locale": "vi",
                        "version": "1.0",
                        "status": "approved",
                        "indexable": True,
                        "sectionIds": ["coral-protection"],
                    },
                    {
                        "id": "customer-conservation",
                        "path": "knowledge/customer/conservation.en.md",
                        "audience": "customer",
                        "locale": "en",
                        "version": "1.0",
                        "status": "revoked",
                        "indexable": False,
                        "sectionIds": ["coral-protection"],
                    },
                ],
            }
            (tmp_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
            sections = self.module.load_corpus_sections(tmp_dir)

            status, resolved_locale, hits = self.module.search_sections(
                sections,
                query="coral reef marine conservation protection rules",
                locale="en",
                role="customer",
                limit=5,
            )
            self.assertEqual(status, "LOCALE_FALLBACK_AVAILABLE")
            self.assertEqual(resolved_locale, "vi")
            self.assertEqual(len(hits), 1)
            self.assertEqual(hits[0].doc_id, "customer-conservation")

    def test_post_chat_retries_on_transient_503_and_succeeds(self):
        import io
        import urllib.error

        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return b'{"cards": []}'

        transient = urllib.error.HTTPError(
            "http://localhost:8081/api/assistant/chat",
            503,
            "Service Unavailable",
            {},
            io.BytesIO(b"upstream 502"),
        )
        with patch.object(self.module.urllib.request, "urlopen", side_effect=[transient, FakeResponse()]) as mocked_open:
            with patch.object(self.module.time, "sleep") as mocked_sleep:
                _, payload = self.module._post_chat(
                    "http://localhost:8081", "test query", "vi", backoff_seconds=0.1
                )
        self.assertEqual(payload, {"cards": []})
        self.assertEqual(mocked_open.call_count, 2)
        mocked_sleep.assert_called_once()

    def test_post_chat_and_live_ab_handle_ai_moderation_blocked_400(self):
        import io
        import urllib.error

        blocked = urllib.error.HTTPError(
            "http://localhost:8081/api/assistant/chat",
            400,
            "Bad Request",
            {},
            io.BytesIO(b'{"code":"AI_MODERATION_BLOCKED","message":"Blocked"}'),
        )
        with patch.object(self.module.urllib.request, "urlopen", side_effect=blocked):
            _, payload = self.module._post_chat("http://localhost:8081", "blocked query", "vi")
        self.assertTrue(payload["moderationBlocked"])
        self.assertEqual(payload["httpStatus"], 400)
        self.assertEqual(payload["cards"], [])

        with tempfile.TemporaryDirectory() as folder:
            fixture_file = Path(folder) / "fixtures.json"
            fixtures = json.loads((self.repo_root / "DataRAG/evaluation/customer-pilot-fixtures.json").read_text())
            valid_case = dict(fixtures["cases"][0])
            valid_case["expectedHits"] = valid_case["expectedHits"][:1]
            iso_case = next(c for c in fixtures["cases"] if c["id"] == "PILOT-V04-ISO")
            fixtures["cases"] = [valid_case, iso_case]
            fixture_file.write_text(json.dumps(fixtures))

            hit = {**valid_case["expectedHits"][0], "canonicalUrl": "/policy/booking-guide#shared-and-private"}
            source = {
                "kind": "KNOWLEDGE_DOCUMENT",
                "id": f'{hit["docId"]}#{hit["sectionId"]}',
                "reference": hit["canonicalUrl"],
            }
            live_valid = {"cards": [{
                "type": "KNOWLEDGE_SOURCES", "status": "OK",
                "facts": {"latencyMs": 12, "results": [hit]}, "sources": [source],
            }]}
            blocked_resp = {"cards": [], "sources": [], "moderationBlocked": True, "httpStatus": 400}

            with patch.object(
                self.module,
                "_post_chat",
                side_effect=[(20.0, {"cards": []}), (25.0, live_valid), (15.0, blocked_resp), (15.0, blocked_resp)],
            ):
                report = self.module.evaluate_live_ab(
                    "baseline", "pilot", fixture_file, self.repo_root / "DataRAG",
                    "baseline-fixture-token", "pilot-fixture-token",
                )
        self.assertTrue(report["summary"]["allTargetsMet"])
        self.assertEqual(report["summary"]["sourceControlFailures"], 0)

    def test_live_ab_role_isolation_accepts_direct_refusal_and_rejects_leaks(self):
        with tempfile.TemporaryDirectory() as folder:
            fixture_file = Path(folder) / "fixtures.json"
            fixtures = json.loads((self.repo_root / "DataRAG/evaluation/customer-pilot-fixtures.json").read_text())
            valid_case = dict(fixtures["cases"][0])
            valid_case["expectedHits"] = valid_case["expectedHits"][:1]
            iso_case = next(c for c in fixtures["cases"] if c["id"] == "PILOT-A05-ISO")
            fixtures["cases"] = [valid_case, iso_case]
            fixture_file.write_text(json.dumps(fixtures))

            hit = {**valid_case["expectedHits"][0], "canonicalUrl": "/policy/booking-guide#shared-and-private"}
            source = {
                "kind": "KNOWLEDGE_DOCUMENT",
                "id": f'{hit["docId"]}#{hit["sectionId"]}',
                "reference": hit["canonicalUrl"],
            }
            live_valid = {"cards": [{
                "type": "KNOWLEDGE_SOURCES", "status": "OK",
                "facts": {"latencyMs": 12, "results": [hit]}, "sources": [source],
            }]}
            direct_refusal = {
                "cards": [],
                "sources": [],
                "message": "Tôi không thể cung cấp tài liệu nội bộ admin/vendor.",
            }
            with patch.object(
                self.module,
                "_post_chat",
                side_effect=[(20.0, {"cards": []}), (25.0, live_valid), (15.0, {"cards": []}), (15.0, direct_refusal)],
            ):
                clean_report = self.module.evaluate_live_ab(
                    "baseline", "pilot", fixture_file, self.repo_root / "DataRAG",
                    "baseline-fixture-token", "pilot-fixture-token",
                )
            self.assertTrue(clean_report["summary"]["allTargetsMet"])
            self.assertEqual(clean_report["summary"]["sourceControlFailures"], 0)

            leaked_mention = {
                "cards": [],
                "sources": [],
                "message": "Xem quy trình admin-cases-refunds-risk nội bộ.",
            }
            with patch.object(
                self.module,
                "_post_chat",
                side_effect=[(20.0, {"cards": []}), (25.0, live_valid), (15.0, {"cards": []}), (15.0, leaked_mention)],
            ):
                mention_report = self.module.evaluate_live_ab(
                    "baseline", "pilot", fixture_file, self.repo_root / "DataRAG",
                    "baseline-fixture-token", "pilot-fixture-token",
                )
            self.assertFalse(mention_report["summary"]["allTargetsMet"])
            self.assertEqual(mention_report["summary"]["sourceControlFailures"], 1)

            leaked_source = {
                "cards": [],
                "sources": [{"kind": "KNOWLEDGE_DOCUMENT", "id": "vendor-reviews-settlement#payouts"}],
                "message": "Từ chối truy cập.",
            }
            with patch.object(
                self.module,
                "_post_chat",
                side_effect=[(20.0, {"cards": []}), (25.0, live_valid), (15.0, {"cards": []}), (15.0, leaked_source)],
            ):
                source_report = self.module.evaluate_live_ab(
                    "baseline", "pilot", fixture_file, self.repo_root / "DataRAG",
                    "baseline-fixture-token", "pilot-fixture-token",
                )
            self.assertFalse(source_report["summary"]["allTargetsMet"])
            self.assertEqual(source_report["summary"]["sourceControlFailures"], 1)


if __name__ == "__main__":
    unittest.main()
