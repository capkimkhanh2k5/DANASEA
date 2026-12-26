import importlib.util
import json
import tempfile
import unittest
from pathlib import Path


def _load_sync_module():
    script_path = Path(__file__).resolve().parents[1] / "ai" / "sync_rag_corpus.py"
    spec = importlib.util.spec_from_file_location("sync_rag_corpus", script_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class SyncRagCorpusTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.module = _load_sync_module()
        cls.repo_root = Path(__file__).resolve().parents[2]

    def _write_sample_corpus(self, root: Path, *, status: str = "approved", indexable: bool = True,
                             canonical_url: str | None = "/policy/safety",
                             section_ids: list[str] | None = None) -> None:
        (root / "knowledge" / "customer").mkdir(parents=True, exist_ok=True)
        (root / "knowledge" / "customer" / "sample.vi.md").write_text(
            "# Sample Policy\n\n## Section One\n\nRule A.\n\n## Section Two\n\nRule B.\n",
            encoding="utf-8",
        )
        manifest = {
            "schemaVersion": 1,
            "corpusVersion": "2026.12.13-test.1",
            "documents": [
                {
                    "id": "customer-sample",
                    "path": "knowledge/customer/sample.vi.md",
                    "audience": "customer",
                    "locale": "vi",
                    "version": "1.0",
                    "status": status,
                    "indexable": indexable,
                    "effectiveFrom": "2026-12-13T00:00:00Z" if indexable else None,
                    "canonicalUrl": canonical_url,
                    "sectionIds": section_ids if section_ids is not None else ["sec-one", "sec-two"],
                }
            ],
        }
        (root / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    def test_sync_and_check_detects_drift_and_prunes_stale_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            source = tmp_path / "DataRAG"
            target = tmp_path / "resources" / "rag"
            self._write_sample_corpus(source)

            target.mkdir(parents=True)
            stale = target / "knowledge" / "stale.md"
            stale.parent.mkdir(parents=True)
            stale.write_text("stale", encoding="utf-8")

            checksums = self.module.sync_corpus(source, target)
            self.assertEqual(checksums["corpusVersion"], "2026.12.13-test.1")
            self.assertFalse(stale.exists())

            ok, errors = self.module.verify_corpus_sync(source, target)
            self.assertTrue(ok, errors)

            # Mutate bundled file and confirm drift check fails.
            bundled = target / "knowledge" / "customer" / "sample.vi.md"
            bundled.write_text(bundled.read_text(encoding="utf-8") + "\ndrift\n", encoding="utf-8")
            ok_after_drift, drift_errors = self.module.verify_corpus_sync(source, target)
            self.assertFalse(ok_after_drift)
            self.assertTrue(any("Content mismatch" in err for err in drift_errors))

    def test_rejects_draft_or_missing_canonical_url_when_indexable(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "DataRAG"
            self._write_sample_corpus(source, status="draft", indexable=True)
            with self.assertRaises(self.module.CorpusValidationError):
                self.module.validate_and_collect(source)

            self._write_sample_corpus(source, status="approved", indexable=True, canonical_url=None)
            with self.assertRaises(self.module.CorpusValidationError):
                self.module.validate_and_collect(source)

            self._write_sample_corpus(source, status="approved", indexable=True, section_ids=["only-one"])
            with self.assertRaises(self.module.CorpusValidationError):
                self.module.validate_and_collect(source)

    def test_repo_datarag_and_bundled_resources_match(self):
        source = self.repo_root / "DataRAG"
        manifest, _ = self.module.validate_and_collect(source)
        docs = manifest["documents"]
        privacy_docs = [doc for doc in docs if doc["id"] == "customer-privacy-account"]
        self.assertEqual(len(privacy_docs), 2)
        for doc in privacy_docs:
            self.assertEqual(doc["status"], "approved")
            self.assertTrue(doc["indexable"], "customer-privacy-account must be indexable once POL-08 is synced")
            self.assertEqual(doc["canonicalUrl"], "/policy/privacy")
            self.assertEqual(doc["sectionIds"], ["account-security", "data-categories", "data-requests"])

        waiver_docs = [doc for doc in docs if doc["id"] == "customer-liability-waiver"]
        self.assertEqual(len(waiver_docs), 2)
        for doc in waiver_docs:
            self.assertEqual(doc["status"], "approved")
            self.assertTrue(doc["indexable"], "customer-liability-waiver must be indexable")
            self.assertEqual(doc["canonicalUrl"], "/policy/waiver")
            self.assertEqual(
                doc["sectionIds"],
                [
                    "platform-scope-and-operators",
                    "inherent-marine-risks",
                    "health-and-companion-commitments",
                    "onsite-safety-compliance",
                    "weather-and-force-majeure",
                    "liability-scope-and-legal-limits",
                    "electronic-acceptance-records",
                ],
            )

        target = self.repo_root / "backend" / "src" / "main" / "resources" / "rag"
        if target.is_dir():
            ok, errors = self.module.verify_corpus_sync(source, target)
            self.assertTrue(ok, errors)


if __name__ == "__main__":
    unittest.main()
