import hashlib
import importlib
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
profile = importlib.import_module('q4_profile')


def archive(*, bad_hash=False, extra=None):
    contents = {f'data/{group}.json': b'{}' for group in profile.GROUPS}
    manifest = '\n'.join(
        f"{'0' * 64 if bad_hash else hashlib.sha256(raw).hexdigest()}  {name}"
        for name, raw in contents.items()
    )
    buf = io.BytesIO()
    with ZipFile(buf, 'w') as bundle:
        bundle.writestr('DB_Demo_Q4/MANIFEST.sha256', manifest)
        for name, raw in contents.items():
            bundle.writestr('DB_Demo_Q4/' + name, raw)
        if extra:
            bundle.writestr(extra, 'unsupported')
    return buf.getvalue()


class Q4ProfileTests(unittest.TestCase):
    def test_manifest_detects_changed_payload(self):
        self.assertEqual(len(profile.unpack(archive())), 5)
        with self.assertRaisesRegex(profile.ReviewBlock, 'CHECKSUM'):
            profile.unpack(archive(bad_hash=True))

    def test_reject_unexpected_zip_path(self):
        with self.assertRaisesRegex(profile.ReviewBlock, 'ZIP_MEMBERS'):
            profile.unpack(archive(extra='../unsafe.json'))

    def test_duplicate_json_key(self):
        with self.assertRaisesRegex(profile.ReviewBlock, 'DUPLICATE_JSON_KEY'):
            profile.decode_json(b'{"id":1,"id":2}')

    def test_duplicate_composite_key(self):
        records = [{'slot_id': 'a', 'option_id': 'b'}, {'slot_id': 'a', 'option_id': 'c'}]
        profile.unique_key(records, ('slot_id', 'option_id'))
        with self.assertRaisesRegex(profile.ReviewBlock, 'DUPLICATE_OR_MISSING_KEY'):
            profile.unique_key(records + records[:1], ('slot_id', 'option_id'))

    def test_database_failure_reports_sqlstate_only(self):
        with patch.object(profile.subprocess, 'run') as run:
            run.return_value.returncode = 3
            run.return_value.stderr = b'ERROR:  23503\nDETAIL: private column'
            report = profile.execute(['psql'], 'ROLLBACK;')
        self.assertEqual(report['status'], 'BLOCKED')
        self.assertEqual(report['sqlstate'], '23503')
        self.assertNotIn('private column', json.dumps(report))

    def test_conflict_sqlstate(self):
        with patch.object(profile.subprocess, 'run') as run:
            run.return_value.returncode = 3
            run.return_value.stderr = b'ERROR:  PDD01\n'
            report = profile.execute(['psql'], 'ROLLBACK;')
        self.assertEqual(report['status'], 'CONFLICT')
