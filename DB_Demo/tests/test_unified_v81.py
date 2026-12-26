"""Offline invariants for the unified database, independent of the staging instance."""
import collections
import datetime as dt

import json
import sys
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import unified_v81 as loader


class UnifiedV81(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.meta=json.loads((ROOT/'unified.json').read_text(encoding='utf8'))
        cls.rows={}
        for p in set(cls.meta['files'].values()):
            cls.rows.update(json.loads((ROOT/p).read_text(encoding='utf8'))['unified'])

    def test_complete(self):
        self.assertEqual(set(loader.TABLES),set(self.rows))
        self.assertEqual(len(self.rows),47)
        self.assertEqual({k:loader.digest(v) for k,v in self.rows.items()},self.meta['checksums'])
        self.assertEqual(sum(map(len,self.rows.values())),31205)
        for table,records in self.rows.items():
            if 'id' in records[0]:
                self.assertEqual(len(records),len({r['id'] for r in records}),table)

    def test_preserved_legacy(self):
        # Confirm that every Legacy fixture ID is represented in the unified view.
        for path in set(self.meta['files'].values()):
            data=json.loads((ROOT/path).read_text(encoding='utf8'))
            group=data.pop('unified')
            for k,v in group.items():
                original=([r['sqlRow'] for r in data['records']] if 'records' in data and Path(path).stem==k else data.get(k,[]))
                if original and 'id' in original[0]:
                    self.assertLessEqual({r['id']for r in original},{r['id'] for r in v},k)

    def test_accounts(self):
        users=self.rows['users']
        self.assertEqual(collections.Counter(r['role'] for r in users),{'ADMIN':5,'CUSTOMER':16,'VENDOR':17})
        self.assertEqual(len({r['email'].casefold() for r in users}),38)
        self.assertEqual(sum(r['email'].endswith('@danasea.com') for r in users),34)
        self.assertTrue(all('password_hash' not in r and r['is_email_verified'] for r in users))
        self.assertEqual({r['user_id'] for r in self.rows['vendors']},{r['id'] for r in users if r['role']=='VENDOR'})
        self.assertEqual([r['id'] for r in users if r['email']=='vender_1@danasea.test'],['865a115c-d7f9-5ebd-a36b-1834a590177a'])

    def test_departures(self):
        slots={s['id']:s for s in self.rows['service_slots']}
        self.assertEqual(len(slots),len({(r['service_id'],r['date'],r['start_time']) for r in slots.values()}))
        self.assertEqual(6,len(self.meta['departures']))
        for item in self.rows['booking_items']:
            slot=slots[item['slot_id']]
            self.assertEqual((item['service_id'],item['booking_date'],item['booking_time']),
                             (slot['service_id'],slot['date'],slot['start_time']))
        for item in self.meta['departures']:
            self.assertEqual(slots[item['q4']]['start_time'],item['before'][0])
            for before,after in zip(item['before'],item['after']):
                self.assertEqual(dt.datetime.strptime(after,'%H:%M:%S')-dt.datetime.strptime(before,'%H:%M:%S'),dt.timedelta(minutes=5))
        skipped={k for k,v in self.meta['suppressed_empty_generated']}
        self.assertEqual(skipped,{r['id'] for r in self.meta['legacy_generator_archive']['service_slots'] if not r['booked_count']})
        self.assertFalse(skipped & set(slots))
        for t in ('booking_item_allocations','booking_items','sub_orders'):
            self.assertFalse(skipped & {r['slot_id'] for r in self.rows[t]})

    def test_finances(self):
        self.assertEqual([len(self.rows[k]) for k in ('master_orders','sub_orders','settlements','settlement_line_items','payout_requests')],[298,358,38,359,27])
        self.assertEqual(sum(r['total_amount'] for r in self.rows['master_orders']),441932500)
        self.assertEqual(sum(r['amount'] for r in self.rows['payments'] if r['paid_at'] and r['is_canonical']),412192500)
        self.assertEqual(sum(r['amount'] for r in self.rows['refunds'] if r['status']=='PROCESSED'),28175000)
        self.assertEqual(sum(r['net_payable_amount'] for r in self.rows['settlements']),326406500)
        active=[r['sub_order_id'] for r in self.rows['settlement_line_items'] if r['excluded_reason'] in (None,'NONE')]
        self.assertEqual(len(active),len(set(active)))

    def test_reviews(self):
        subs={i['id']for i in self.rows['sub_orders']}
        reviews=self.rows['reviews']
        archive = json.loads((ROOT/'transactions/reviews.json').read_bytes())['showcase_unified']
        self.assertEqual(loader.digest(archive),self.meta['archive_sha256'])
        self.assertEqual([len(reviews),len(archive)], [214,435])
        self.assertTrue(all(r['sub_order_id'] in subs for r in reviews))
        self.assertTrue(all(r['sub_order_id'] not in subs for r in archive))
        self.assertEqual(len({r['id'] for r in archive+reviews}),649)
        original=json.loads((ROOT/'transactions/reviews.json').read_text(encoding='utf8'))['showcase_reviews']
        def content(rows):
            return {r['id']:(r['sub_order_id'],r['comment'],r['rating']) for r in rows}
        self.assertEqual(content(original),content(archive))
        for table,key in [('services','service_id'),('vendors','vendor_id')]:
            counts=collections.Counter(r[key] for r in reviews if r['is_visible'])
            for r in self.rows[table]:
                self.assertEqual(counts[r['id']],r['rating_count'])

    def test_promotions(self):
        active=[r for r in self.rows['flash_sales'] if r['status']=='ENABLED']
        for x in active:
            for y in active:
                if x['id']!=y['id'] and x['option_id']==y['option_id']:
                    self.assertFalse(x['starts_at']<y['ends_at'] and x['ends_at']>y['starts_at'])
        self.assertEqual([r['state']for r in self.rows['flash_sale_allocations']],['CONSUMED'])
        uses=collections.Counter(r['discount_code_id'] for r in self.rows['discount_redemptions'])
        self.assertTrue(all(uses[c['id']]==c['used_count'] for c in self.rows['discount_codes']))

    def test_equipment_and_assets(self):
        self.assertEqual(86,len(self.rows['vendor_equipment']))
        self.assertFalse(any('demo' in r['name'].lower() for r in self.rows['vendor_equipment']))
        for t,n in [('service_images',72),('vendor_documents',27),('service_safety_documents',24)]:
            self.assertEqual(len(self.rows[t]),n)
            for row in self.rows[t]:
                self.assertTrue(any(str(x).startswith('https://res.cloudinary.com/') for x in row.values()))

    def test_unified_replace_sql_and_database_guard(self):
        sql = loader.wrapped(self.meta, self.rows, 'danasea', False, {}, replace_existing=True)
        for token in (
            'SERIALIZABLE',
            'demo_reset_keep',
            'TRUNCATE TABLE public.flash_sale_allocations,public.flash_sale_campaigns,public.flash_sale_hold_requests,public.flash_sales;',
            'protected_before',
            'demo_pending_settlement_correction',
            'ROLLBACK;',
        ):
            self.assertIn(token, sql)
        self.assertNotIn('DISABLE TRIGGER', sql.upper())

        import install_demo_data as installer
        from unittest.mock import patch
        parser = installer.build_parser()
        with patch.object(loader, 'load', side_effect=RuntimeError('stop-after-guard')):
            # Isolated mode still rejects production DB names.
            args_iso = parser.parse_args(['--unified', '--dry-run', '--database', 'danasea'])
            with self.assertRaisesRegex(ValueError, 'danasea_unified_'):
                loader.run(args_iso)
            # --unified --replace permits configured production/restore DB names.
            args_rep = parser.parse_args(['--unified', '--replace', '--dry-run', '--database', 'danasea'])
            with self.assertRaisesRegex(RuntimeError, 'stop-after-guard'):
                loader.run(args_rep)
