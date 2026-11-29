"""Unit tests for install_demo_data.py contracts, safety guards, and reconciliation logic."""
from pathlib import Path
import copy
import json
import runpy
import tempfile
import unittest
import uuid
from datetime import date
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
TRANS_DIR = ROOT / 'transactions' if (ROOT / 'transactions').is_dir() else ROOT / 'data'
INSTALLER = runpy.run_path(str(ROOT / 'install_demo_data.py'))


class UnifiedInstallerTest(unittest.TestCase):
    def test_credentials_are_required_without_a_source_default(self):
        resolve = INSTALLER.get('resolve_demo_password')
        self.assertTrue(callable(resolve), 'Missing explicit runtime credential provisioning')
        args = INSTALLER['build_parser']().parse_args([])
        with patch.dict('os.environ', {}, clear=True), patch('sys.stdin.isatty', return_value=False), self.assertRaises(ValueError):
            resolve(args)
        with patch.dict('os.environ', {'DEMO_USER_PASSWORD': 'short'}, clear=True), self.assertRaises(ValueError):
            resolve(args)

    def test_replace_uses_the_demo_default_and_accepts_it_through_stdin(self):
        resolve = INSTALLER['resolve_demo_password']
        parse = INSTALLER['build_parser']().parse_args
        with patch.dict('os.environ', {}, clear=True), patch('sys.stdin.isatty', return_value=False):
            self.assertEqual('danasea@2026', resolve(parse(['--replace', '--dry-run'])))
            args = parse(['--replace', '--apply', '--demo-password-stdin'])
            with patch('sys.stdin.readline', return_value='danasea@2026\n'):
                self.assertEqual('danasea@2026', resolve(args))
            with patch('sys.stdin.readline', return_value='danasea123\n'), self.assertRaises(ValueError):
                resolve(args)

    def test_booking_anchor_dates_are_preserved_when_import_date_moves(self):
        from datetime import date

        base, trans, _ = INSTALLER['load_fixtures']()
        anchors = {item['slot_id']: item['booking_date'] for item in trans['booking_items']}
        self.assertEqual(25, len(anchors))
        for today in (date(2026, 11, 5), date(2027, 3, 1)):
            INSTALLER['prepare_slots'](base, trans, {}, today=today)
            self.assertEqual(anchors, {s['id']: s['date'] for s in base['service_slots']})
            self.assertEqual(90, INSTALLER['DEMO_HORIZON_DAYS'])

    def test_cleanup_requires_import_ownership(self):
        base, trans, _ = INSTALLER['load_fixtures']()
        with self.assertRaisesRegex(ValueError, 'ownership|receipt'):
            INSTALLER['execute_cleanup'](None, base, trans)

    def test_preflight_rejects_corrupted_booking_and_settlement(self):
        for table, field, value in [('booking_items', 'price', '999.00'), ('refunds', 'payment_id', '00030000-0000-0000-0000-000000000001'), ('settlements', 'net_payable_amount', '9999999.00'), ('master_orders', 'payment_status', 'UNPAID'), ('sub_orders', 'status', 'PENDING'), ('payout_requests', 'vendor_id', '5a53c8e5-3a76-5383-b104-17b22d4af50f')]:
            base, trans, _ = INSTALLER['load_fixtures']()
            trans[table][0][field] = value
            with self.subTest(table=table), self.assertRaises(ValueError):
                INSTALLER['validate_transactions'](base, trans)

    def test_ownership_target_mismatch_is_rejected(self):
        base, trans, _ = INSTALLER['load_fixtures']()
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'receipt.json'
            path.write_text(json.dumps({'version': 1, 'target': {'database': 'real_db', 'endpoint': 'real_host'}}))
            args = INSTALLER['build_parser']().parse_args(['--ownership-file', str(path)])
            with self.assertRaisesRegex(ValueError, 'target'):
                INSTALLER['load_ownership'](args, base, trans)

    def test_load_fixtures_counts(self):
        base_rows, trans_rows, manifest = INSTALLER['load_fixtures']()
        base_count = sum(len(rs) for rs in base_rows.values())
        trans_count = sum(len(rs) for rs in trans_rows.values())
        self.assertEqual(339, base_count, "Expected canonical fixtures and anchored inventory")
        self.assertEqual(348, trans_count, "Expected 348 transaction records")
        self.assertEqual(687, base_count + trans_count, "Expected canonical records without the rolling schedule")
        self.assertEqual(81, len(manifest), "Expected 77 catalog assets and four dispute illustrations")

    def test_align_schema_defaults_populates_missing_columns(self):
        sample = {
            'vendors': [
                {'id': 'ba010000-0000-0000-0000-000000000010'},
                {'id': 'ba010000-0000-0000-0000-000000000011'},
            ],
            'services': [{'id': '088d874c-a61e-5b58-a7a9-497f32a56901'}],
            'service_slots': [{'id': 'ed7319d7-6309-5277-bb88-43a2c5c87620'}],
            'payments': [{'id': '00030000-0000-0000-0000-000000000001'}],
            'refunds': [{'id': '00040000-0000-0000-0000-000000000001', 'amount': '100.00'}],
            'settlements': [{'id': '00060000-0000-0000-0000-000000000001', 'gross_amount': '1000.00'}],
            'payout_requests': [{'id': '00080000-0000-0000-0000-000000000001'}],
            'master_orders': [{'id': '00010000-0000-0000-0000-000000000042'}],
            'sub_orders': [{'id': '00020000-0000-0000-0000-000000000042'}]
        }
        colmap = {
            ('vendors', 'vendor_code'): {'column_name': 'vendor_code'},
            ('services', 'waiver_required'): {'column_name': 'waiver_required'},
            ('services', 'service_code'): {'column_name': 'service_code'},
            ('service_slots', 'slot_code'): {'column_name': 'slot_code'},
            ('payments', 'payment_code'): {'column_name': 'payment_code'},
            ('refunds', 'retry_count'): {'column_name': 'retry_count'},
            ('refunds', 'verification_attempts'): {'column_name': 'verification_attempts'},
            ('refunds', 'refund_code'): {'column_name': 'refund_code'},
            ('settlements', 'version'): {'column_name': 'version'},
            ('settlements', 'settlement_code'): {'column_name': 'settlement_code'},
            ('payout_requests', 'payout_code'): {'column_name': 'payout_code'},
            ('master_orders', 'order_code'): {'column_name': 'order_code'},
            ('sub_orders', 'sub_order_code'): {'column_name': 'sub_order_code'}
        }
        INSTALLER['align_schema_defaults'](sample, colmap)
        self.assertEqual('VEN-BA010000', sample['vendors'][0]['vendor_code'])
        self.assertEqual('VEN-BA010000-2', sample['vendors'][1]['vendor_code'])
        self.assertFalse(sample['services'][0]['waiver_required'])
        self.assertEqual(1, sample['services'][0]['waiver_version'])
        self.assertEqual('SRV-088D874C', sample['services'][0]['service_code'])
        self.assertEqual('SLOT-ED7319D7', sample['service_slots'][0]['slot_code'])
        self.assertEqual('PAYU-00030001', sample['payments'][0]['payment_code'])
        self.assertEqual(0, sample['refunds'][0]['retry_count'])
        self.assertEqual(0, sample['refunds'][0]['verification_attempts'])
        self.assertEqual('REF-00040001', sample['refunds'][0]['refund_code'])
        self.assertEqual(0, sample['settlements'][0]['version'])
        self.assertEqual('STL-00060001', sample['settlements'][0]['settlement_code'])
        self.assertEqual('PAYV-00080001', sample['payout_requests'][0]['payout_code'])
        self.assertEqual('ORD-00010042', sample['master_orders'][0]['order_code'])
        self.assertEqual('SUB-00020042', sample['sub_orders'][0]['sub_order_code'])

    def test_align_schema_defaults_preserves_existing_values(self):
        sample = {
            'vendors': [{'id': 'ba010000-0000-0000-0000-000000000010', 'vendor_code': 'VEN-CUSTOM'}],
            'refunds': [{'id': '00040000-0000-0000-0000-000000000001', 'retry_count': 5, 'verification_attempts': 2, 'refund_code': 'REF-CUSTOM'}],
            'settlements': [{'id': '00060000-0000-0000-0000-000000000001', 'version': 3, 'settlement_code': 'STL-CUSTOM'}],
            'master_orders': [{'id': '00010000-0000-0000-0000-000000000042', 'order_code': 'ORD-CUSTOM'}],
            'sub_orders': [{'id': '00020000-0000-0000-0000-000000000042', 'sub_order_code': 'SUB-CUSTOM'}]
        }
        colmap = {
            ('vendors', 'vendor_code'): {'column_name': 'vendor_code'},
            ('refunds', 'retry_count'): {'column_name': 'retry_count'},
            ('refunds', 'verification_attempts'): {'column_name': 'verification_attempts'},
            ('refunds', 'refund_code'): {'column_name': 'refund_code'},
            ('settlements', 'version'): {'column_name': 'version'},
            ('settlements', 'settlement_code'): {'column_name': 'settlement_code'},
            ('master_orders', 'order_code'): {'column_name': 'order_code'},
            ('sub_orders', 'sub_order_code'): {'column_name': 'sub_order_code'}
        }
        INSTALLER['align_schema_defaults'](sample, colmap)
        self.assertEqual('VEN-CUSTOM', sample['vendors'][0]['vendor_code'])
        self.assertEqual(5, sample['refunds'][0]['retry_count'])
        self.assertEqual(2, sample['refunds'][0]['verification_attempts'])
        self.assertEqual('REF-CUSTOM', sample['refunds'][0]['refund_code'])
        self.assertEqual(3, sample['settlements'][0]['version'])
        self.assertEqual('STL-CUSTOM', sample['settlements'][0]['settlement_code'])
        self.assertEqual('ORD-CUSTOM', sample['master_orders'][0]['order_code'])
        self.assertEqual('SUB-CUSTOM', sample['sub_orders'][0]['sub_order_code'])

    def test_legacy_cloudinary_url_is_classified_as_reconcilable(self):
        db_val = "https://res.cloudinary.com/dbkxwc5gr/image/upload/v1792170671/danasea_demo_data_package/services/sample.jpg"
        exp_val = "https://res.cloudinary.com/xmxguqpi/image/upload/v1793219667/danasea_demo_data_package/services/sample.jpg"
        self.assertIn(INSTALLER['LEGACY_CLOUD'], db_val)
        self.assertIn(INSTALLER['TARGET_CLOUD'], exp_val)

    def test_reverse_cleanup_dependency_order(self):
        order = INSTALLER['REVERSE_CLEANUP_ORDER']
        self.assertEqual(21, len(order), "Cleanup must cover all 21 entity tables")
        # Children must come before parents
        self.assertLess(order.index('payout_requests'), order.index('settlements'))
        self.assertLess(order.index('settlement_line_items'), order.index('settlements'))
        self.assertLess(order.index('settlement_line_items'), order.index('sub_orders'))
        self.assertLess(order.index('refunds'), order.index('sub_orders'))
        self.assertLess(order.index('payments'), order.index('master_orders'))
        self.assertLess(order.index('sub_orders'), order.index('master_orders'))
        self.assertLess(order.index('sub_orders'), order.index('booking_items'))
        self.assertLess(order.index('booking_item_allocations'), order.index('booking_items'))
        self.assertLess(order.index('booking_items'), order.index('bookings'))
        self.assertLess(order.index('service_safety_documents'), order.index('services'))
        self.assertLess(order.index('service_images'), order.index('services'))
        self.assertLess(order.index('vendor_documents'), order.index('vendors'))
        self.assertLess(order.index('service_slot_units'), order.index('service_slots'))
        self.assertLess(order.index('service_slots'), order.index('services'))
        self.assertLess(order.index('service_options'), order.index('services'))
        self.assertLess(order.index('services'), order.index('vendors'))
        self.assertLess(order.index('vendors'), order.index('users'))
        self.assertLess(order.index('services'), order.index('categories'))

    def test_cleanup_preserves_flyway_baseline_categories(self):
        base_rows, _, _ = INSTALLER['load_fixtures']()
        all_category_ids = {c['id'] for c in base_rows['categories']}
        demo_category_ids = [cid for cid in all_category_ids if cid not in INSTALLER['FLYWAY_BASELINE_CATEGORIES']]
        self.assertEqual(12, len(all_category_ids))
        self.assertEqual(7, len(demo_category_ids), "Only the 7 demo categories should be targeted for cleanup")

    def test_verify_backup_validation(self):
        with tempfile.NamedTemporaryFile(delete=False) as f:
            f.write(b"NOT_A_PGDMP_FILE")
            invalid_path = Path(f.name)
        try:
            with self.assertRaisesRegex(ValueError, "magic header PGDMP mismatch"):
                INSTALLER['verify_backup'](invalid_path)
        finally:
            if invalid_path.exists():
                invalid_path.unlink()

        with tempfile.NamedTemporaryFile(delete=False) as f:
            f.write(b"PGDMP\x01\x0f\x00\x00\x00\x00\x00\x00\x00\x00\x00")
            valid_path = Path(f.name)
        try:
            with self.assertRaisesRegex(ValueError, 'archive|verify|pg_restore'):
                INSTALLER['verify_backup'](valid_path)
        finally:
            if valid_path.exists():
                valid_path.unlink()

    def test_validate_identity(self):
        for version in ('43', '44'):
            with self.subTest(version=version):
                INSTALLER['validate_identity']({'database': 'danasea', 'schema': 'public',
                                                'failed': 0, 'flyway': version}, 'danasea')

        baseline = {'database': 'danasea', 'schema': 'public', 'failed': 0, 'flyway': '43'}
        for change in ({'database': 'other'}, {'schema': 'private'}, {'failed': 1}, {'flyway': '42'}):
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'Database/schema/Flyway mismatch'):
                INSTALLER['validate_identity'](dict(baseline, **change), 'danasea')

    def test_canonical_transactions_have_zero_syntax_issues(self):
        data = json.loads((TRANS_DIR / 'demo_transactions.json').read_text(encoding='utf8'))
        for t in INSTALLER['TRANSACTION_TABLES']:
            for row in data[t]:
                self.assertIn('id', row)
                # Ensure each ID parses as valid UUID
                parsed = uuid.UUID(row['id'])
                self.assertEqual(row['id'].lower(), str(parsed).lower())

    def test_cli_parser_defaults(self):
        parser = INSTALLER['build_parser']()
        args = parser.parse_args([])
        self.assertFalse(args.apply)
        self.assertFalse(args.dry_run)
        self.assertFalse(args.cleanup)
        self.assertEqual('127.0.0.1', args.host)
        self.assertEqual(5432, args.port)
        self.assertEqual('danasea', args.database)
        self.assertEqual('postgres', args.user)


if __name__ == '__main__':
    unittest.main()
