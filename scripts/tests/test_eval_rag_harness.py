import importlib.util
import json
import tempfile
import unittest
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
        self.assertEqual(summary["localeFallbackAccuracy"], 1.0)
        self.assertLessEqual(summary["retrievalLatencyP95Ms"], 300.0)
        self.assertTrue(summary["allTargetsMet"])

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


if __name__ == "__main__":
    unittest.main()
