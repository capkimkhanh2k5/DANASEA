"""Reproduce #359 against the source snapshot and enforce corrected invariants."""
import collections
import datetime
import json
import sys
import unittest
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import unified_v81 as loader


class Review359(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.meta = json.loads((ROOT / 'unified.json').read_bytes())
        cls.rows = {}
        for path in set(cls.meta['files'].values()):
            cls.rows.update(json.loads((ROOT / path).read_bytes())['unified'])
        cls.index = {table: {x.get('id'): x for x in rows} for table, rows in cls.rows.items()}

    def test_review_integrity_and_rating(self):
        for review in self.rows['reviews']:
            sub = self.index['sub_orders'][review['sub_order_id']]
            master = self.index['master_orders'][sub['master_order_id']]
            self.assertEqual(sub['status'], 'COMPLETED')
            self.assertEqual((master['customer_id'], sub['service_id'], sub['vendor_id']),
                             tuple(review[k] for k in ('customer_id', 'service_id', 'vendor_id')))
            self.assertGreaterEqual(review['created_at'], sub['checked_in_at'] or sub['created_at'])
        for table, field, fk in [('services','avg_rating','service_id'), ('vendors','rating_avg','vendor_id')]:
            for x in self.rows[table]:
                ratings = [r['rating'] for r in self.rows['reviews'] if r[fk] == x['id'] and r['is_visible']]
                avg = (Decimal(sum(ratings))/max(1,len(ratings))).quantize(Decimal('0.01'), ROUND_HALF_UP)
                self.assertEqual((x['rating_count'], Decimal(str(x[field]))), (len(ratings), avg))

    def test_review_coverage_and_provenance(self):
        from copy import deepcopy
        loader.validate_review_coverage(self.meta, self.rows)
        rows = dict(self.rows, reviews=deepcopy(self.rows['reviews']))
        self.assertEqual(len(self.meta['review_coverage']['added_ids']), 48)
        rows['reviews'][-1]['sub_order_id'] = rows['reviews'][0]['sub_order_id']
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            loader.validate_review_coverage(self.meta, rows)
        rows['reviews'][0]['comment'] += '!'
        with self.assertRaisesRegex(ValueError, 'Source reviews changed'):
            loader.validate_review_coverage(self.meta, rows)

    def test_notifications(self):
        changes = [x for x in self.meta['corrections'] if x['table']=='notifications']
        self.assertEqual(len(changes),7)
        for x in self.rows['notifications']:
            if x['related_entity_type']=='ORDER':
                self.assertEqual(self.index['master_orders'][x['related_entity_id']]['customer_id'],x['user_id'])

    def test_equipment_ownership_and_maintenance(self):
        assignments = collections.defaultdict(set)
        for unit in self.rows['service_slot_units']:
            slot = self.index['service_slots'][unit['slot_id']]
            assignments[unit['equipment_id']].add(slot['id'])
            self.assertEqual(slot['inventory_type'],'SHARED_CAPACITY_UNITS')
            if unit['equipment_id']:
                eq = self.index['vendor_equipment'][unit['equipment_id']]
                self.assertEqual(eq['vendor_id'],self.index['services'][slot['service_id']]['vendor_id'])
        self.assertEqual(sum(not u['equipment_id'] for u in self.rows['service_slot_units']),1209)
        self.assertEqual(len(set(self.index['vendor_equipment'])-set(assignments)),12)
        for row in self.rows['equipment_maintenance']:
            self.assertIn(row['equipment_id'],self.index['vendor_equipment'])
            self.assertFalse(assignments[row['equipment_id']])
            self.assertEqual((row['affected_slots'],row['moved_allocations']),(0,0))

    def test_payment_capture_refund_and_late_cancellation(self):
        payments=[p for p in self.rows['payments'] if p['paid_at']]
        self.assertTrue(all(p['is_canonical'] and p['status'] in ('SUCCESS','REFUNDED') for p in payments))
        self.assertEqual(len(set(p['master_order_id'] for p in payments)),len(payments))
        changed={c['id'] for c in self.meta['corrections'] if c['table']=='payments'}
        totals=collections.Counter()
        for p in payments:
            master=self.index['master_orders'][p['master_order_id']]
            self.assertEqual(p['amount'],master['total_amount'])
            if p['id'] in changed:
                totals[master['payment_status']]+=p['amount']
            refunds=[f for f in self.rows['refunds'] if f['payment_id']==p['id'] and f['status']=='PROCESSED']
            if p['status']=='REFUNDED':
                self.assertEqual(sum(f['amount'] for f in refunds),p['amount'])
            if master['payment_status']=='NO_REFUND':
                self.assertFalse(refunds)
        self.assertEqual(totals,{'REFUNDED':1940000,'NO_REFUND':1650000})
        self.assertEqual(sum(p['amount'] for p in payments)-sum(f['amount'] for f in self.rows['refunds']
                         if f['status']=='PROCESSED'),384017500)

    def test_commission_snapshot(self):
        rules=sorted((c for c in self.rows['commission_rules'] if c['is_active']),key=lambda c:-c['priority'])
        onboarding=next(c for c in rules if c['target_type']=='ONBOARDING')
        fallback=next(float(c['value'])/100 for c in self.rows['system_configs'] if c['key']=='PLATFORM_COMMISSION_RATE')
        parse=datetime.datetime.fromisoformat
        for s in self.rows['sub_orders']:
            v=self.index['vendors'][s['vendor_id']]
            cat=self.index['services'][s['service_id']]['category_id']
            rate=next((c['commission_rate'] for c in rules if c['target_type']=='CATEGORY' and c['category_id']==cat),fallback)
            end=parse(v['verified_at'] or v['created_at'])+datetime.timedelta(days=onboarding['duration_days'])
            if v['verification_status']=='APPROVED' and parse(s['created_at'])<end:
                rate=onboarding['commission_rate']
            self.assertEqual(s['commission_rate'],rate,s['sub_order_code'])
            self.assertEqual(s['commission_amount'],round(s['commission_basis_amount']*rate,2))
            self.assertEqual(s['vendor_payout_amount'],s['commission_basis_amount']-s['commission_amount'])

    def test_partial_refund_and_dispute_adjustments(self):
        lines=self.rows['settlement_line_items']
        for s in self.rows['sub_orders']:
            if s['status']=='PARTIALLY_REFUNDED':
                line,=[l for l in lines if l['sub_order_id']==s['id'] and not l['excluded_reason']]
                refunded=sum(x['amount'] for x in self.rows['refunds'] if x['sub_order_id']==s['id'] and x['status']=='PROCESSED')
                gross=s['commission_basis_amount']*(1-refunded/s['final_amount'])
                self.assertEqual((line['refund_amount'],line['gross_amount'],line['net_amount']),
                                 (refunded,gross,gross-round(gross*s['commission_rate'],2)))
        open_ids={d['sub_order_id'] for d in self.rows['disputes'] if d['status'] in ('OPEN','UNDER_REVIEW')}
        holds={x['line_id']:x for x in self.meta['settlement_holds']}
        for line in lines:
            if line['excluded_reason']:
                continue
            s=self.index['sub_orders'][line['sub_order_id']]
            if s['id'] in open_ids or s['commission_rate']!=line['commission_rate']:
                hold=holds[line['id']]
                self.assertEqual(hold['settlement_id'],line['settlement_id'])
                self.assertEqual(hold['eligible_net'],0 if s['id'] in open_ids else s['vendor_payout_amount'])
                self.assertEqual(hold['withhold'],line['net_amount']-hold['eligible_net'])
                self.assertFalse(any(p['status']=='PAID' and p['settlement_id']==line['settlement_id']
                                     for p in self.rows['payout_requests']))
        self.assertEqual(sum(h['withhold'] for h in holds.values()),414000)

    def test_hold_ledger_cannot_hide_or_duplicate_a_correction(self):
        loader.validate_settlement_holds(self.meta, self.rows)
        holds = self.meta['settlement_holds']
        for wrong in [holds[1:], holds + holds[:1], [dict(holds[0], withhold=0), *holds[1:]]]:
            with self.assertRaisesRegex(ValueError, 'Settlement hold mismatch'):
                loader.validate_settlement_holds(dict(self.meta, settlement_holds=wrong), self.rows)
        payouts = [dict(p, status='PAID') if p['settlement_id'] == holds[0]['settlement_id'] else p
                   for p in self.rows['payout_requests']]
        with self.assertRaisesRegex(ValueError, 'Invalid frozen payout'):
            loader.validate_settlement_holds(self.meta, dict(self.rows, payout_requests=payouts))

    def test_frozen_payout_reconciles_without_double_subtraction(self):
        summary = loader.validate_settlement_holds(self.meta, self.rows)
        self.assertEqual(summary, dict(settlement='STL-00060004', payout='PAYV-00090004',
            blocked=810000, dispute=405000, separateRateDelta=9000, provisionalBalance=396000,
            disbursableNow=0, posted=False))
        changed = [dict(p, amount=p['amount']-1) if p['payout_code']==summary['payout'] else p
                   for p in self.rows['payout_requests']]
        with self.assertRaisesRegex(ValueError, 'Frozen request'):
            loader.validate_settlement_holds(self.meta, dict(self.rows, payout_requests=changed))

    def test_invoice_evidence_is_not_an_issuance_claim(self):
        records = self.rows['invoices']
        self.assertEqual(len({i['master_order_id'] for i in records}), len(records))
        self.assertEqual(len({i['invoice_number'] for i in records}), len(records))
        for record in records:
            payment, = [p for p in self.rows['payments'] if p['is_canonical']
                        and p['master_order_id'] == record['master_order_id']]
            self.assertTrue(payment['paid_at'])
            if record['issued_at']:
                self.assertGreaterEqual(datetime.datetime.fromisoformat(record['issued_at']),
                                        datetime.datetime.fromisoformat(payment['paid_at']))

    def test_legacy_capture_and_capacity(self):
        import install_demo_data as legacy
        _, rows, _ = legacy.load_fixtures()
        legacy.align_payment_attempt_defaults(rows)
        for payment in rows['payments']:
            self.assertEqual(payment['is_canonical'], bool(payment['paid_at']))
        for sub in rows['sub_orders']:
            self.assertEqual(sub['status'], self.index['sub_orders'][sub['id']]['status'])
        for item in rows['booking_items']:
            self.assertEqual(item.get('capacity_released', False),
                             self.index['booking_items'][item['id']]['capacity_released'])

    def test_draft_scope_and_dispute_window(self):
        cutoff = datetime.date.fromisoformat(self.meta['draft_evaluation_at'][:10])
        periods = self.index['settlements']
        lines = self.rows['settlement_line_items']
        closed = {l['sub_order_id'] for l in lines
                  if periods[l['settlement_id']]['status'] in ('FINALIZED','PAID')
                  and l['excluded_reason'] in (None, 'NONE', 'FULL_REFUND')}
        for draft in periods.values():
            if draft['status'] != 'DRAFT':
                continue
            orders = {s['id']:s for s in self.rows['sub_orders']
                      if s['vendor_id'] == draft['vendor_id'] and s['id'] not in closed
                      and s['status'] in ('COMPLETED','CHECKED_IN','NO_SHOW','REFUNDED','PARTIALLY_REFUNDED')
                      and self.index['service_slots'][s['slot_id']]['date'] <= draft['period_end']}
            items = [l for l in lines if l['settlement_id'] == draft['id']]
            self.assertCountEqual(orders.keys(), [l['sub_order_id'] for l in items])
            for line in items:
                order = orders[line['sub_order_id']]
                day = datetime.date.fromisoformat(self.index['service_slots'][order['slot_id']]['date'])
                refunded = sum(a['amount'] for a in self.rows['refunds']
                               if a['sub_order_id'] == order['id'] and a['status'] == 'PROCESSED')
                self.assertEqual(line['refund_amount'], refunded)
                if order['status'] == 'REFUNDED':
                    self.assertEqual(line['excluded_reason'], 'FULL_REFUND')
                    self.assertEqual(line['net_amount'], 0)
                else:
                    self.assertEqual(line['excluded_reason'] == 'DISPUTE_WINDOW_OPEN',
                                     cutoff <= day + datetime.timedelta(days=7))

    def test_overlapping_periods_not_double_paid(self):
        periods=self.rows['settlements']
        pairs=[(x,y) for x in periods for y in periods if x['id']<y['id'] and x['vendor_id']==y['vendor_id']
               and x['period_start']<=y['period_end'] and x['period_end']>=y['period_start']]
        self.assertEqual(len(pairs),11)
        lines=self.rows['settlement_line_items']
        eligible=[x['sub_order_id'] for x in lines if not x['excluded_reason']]
        self.assertEqual(len(set(eligible)),len(eligible))
        self.assertEqual(sum(l['excluded_reason']=='DISPUTE_WINDOW_OPEN' for l in lines),79)
        for s in periods:
            group=[l for l in lines if l['settlement_id']==s['id'] and not l['excluded_reason']]
            self.assertEqual(sum(l['gross_amount'] for l in group),s['gross_amount'])
            self.assertEqual(sum(l['commission_amount'] for l in group),s['commission_amount'])
            self.assertEqual(sum(l['net_amount'] for l in group)+s['safety_rebate_amount']
                             -(s['vendor_fault_compensation_deducted_amount'] or 0),s['net_payable_amount'])

    def test_historical_redemptions_exhaust_allowance(self):
        used=collections.Counter((d['discount_code_id'],d['customer_id']) for d in self.rows['discount_redemptions'])
        excess=[]
        for (code,user),n in used.items():
            cap=self.index['discount_codes'][code]['max_uses_per_user']
            if cap and n>cap:
                excess.append([code,user,n,cap])
        self.assertEqual(len(excess),8)
        self.assertEqual(sorted(excess),sorted(self.meta['historic_limit_exceptions']))

    def test_confirmed_capacity_and_pending_locks(self):
        seats=collections.Counter()
        slots=collections.Counter()
        pending=collections.Counter()
        for item in self.rows['booking_items']:
            if item['capacity_released']:
                continue
            booking=self.index['bookings'][item['booking_id']]
            allocations=[a for a in self.rows['booking_item_allocations'] if a['booking_item_id']==item['id']]
            quantity=sum(a['allocated_seats'] for a in allocations) or item['quantity']
            if booking['status'] in ('PENDING_PAYMENT','HOLD'):
                pending[item['slot_id']]+=quantity
                continue
            self.assertIn(booking['status'],('CONFIRMED','COMPLETED'))
            slots[item['slot_id']]+=quantity
            for a in allocations:
                seats[a['slot_id'],a['unit_number']]+=a['allocated_seats']
        self.assertEqual((len(pending),sum(pending.values())),(4,8))
        for x in self.rows['service_slot_units']:
            self.assertEqual(seats[x['slot_id'],x['unit_number']],x['booked_count'])
            self.assertLessEqual(x['booked_count'],x['capacity'])
        for x in self.rows['service_slots']:
            self.assertEqual(slots[x['id']],x['booked_count'])
            self.assertLessEqual(x['booked_count']+pending[x['id']],x['capacity'])

    def test_order_states_and_provenance(self):
        for s in self.rows['sub_orders']:
            m=self.index['master_orders'][s['master_order_id']]
            if s['status']=='PARTIALLY_REFUNDED':
                self.assertFalse(self.index['booking_items'][s['booking_item_id']]['capacity_released'])
            if m['order_code']=='ORD-00010036':
                self.assertEqual((m['status'],s['status']),('PAID','CONFIRMED'))
            if s['status']=='CANCELLED' and m['payment_status']=='UNPAID':
                self.assertIsNotNone(s['cancellation_reason'])
        self.assertEqual(sum(s['cancellation_reason']=='PAYMENT_TIMEOUT' for s in self.rows['sub_orders']),25)
        self.assertEqual((len(self.rows['invoices']),len(self.rows['checkin_tokens'])),(248,289))

    def test_recovered_checkins_match_order_and_vendor(self):
        redeemed = [x for x in self.rows['checkin_tokens'] if x['used_at']]
        self.assertEqual(len(redeemed), 286)
        self.assertEqual(len({x['sub_order_id'] for x in redeemed}), len(redeemed))
        for ticket in redeemed:
            self.assertNotIn('qr_token_hash', ticket)
            sub = self.index['sub_orders'][ticket['sub_order_id']]
            self.assertEqual(datetime.datetime.fromisoformat(ticket['used_at']),
                             datetime.datetime.fromisoformat(sub['checked_in_at']))
            self.assertLessEqual(datetime.datetime.fromisoformat(ticket['used_at']),
                                 datetime.datetime.fromisoformat(ticket['expires_at']))
            self.assertEqual(ticket['used_by_vendor_staff_id'], self.index['vendors'][sub['vendor_id']]['user_id'])

    def test_transaction_and_trigger_guards(self):
        sql=loader.wrapped(self.meta,self.rows,'danasea_unified_test',False,{})
        for required in ('SERIALIZABLE','pg_stat_activity','ACCESS EXCLUSIVE','demo_pending_settlement_correction',
                         'RESERVED',"SET state='CONSUMED'",'ROLLBACK;'):
            self.assertIn(required,sql)
        self.assertNotIn('--disable-triggers', sql.lower())
        for path in ROOT.glob('*.py'):
            source=path.read_text(encoding='utf8').upper()
            self.assertNotIn('DISABLE TRIGGER',source)
            self.assertNotIn('SESSION_REPLICATION_ROLE',source)

    def test_schema_v81_and_flyway_crc(self):
        import zlib
        schema = json.loads((ROOT / 'expected_database_schema.json').read_bytes())
        self.assertEqual(len(schema['schema']['triggers']),18)
        spec = schema['unifiedMigration']
        self.assertEqual(self.meta['flyway']['81'],[spec['script'],spec['checksum']])
        migrations = ROOT / 'migrations'
        path, = migrations.glob('V81__*.sql')
        self.assertEqual(path.name,spec['script'])
        self.assertEqual(zlib.crc32(b''.join(path.read_bytes().splitlines())),spec['checksum'] & 0xffffffff)

    def test_restored_constraint_stays_bound_to_flyway(self):
        spec = json.loads((ROOT / 'expected_database_schema.json').read_bytes())['unifiedMigration']
        restored = loader.restored_exclusion_check(spec)
        self.assertIn("('DISPUTE_WINDOW_OPEN'::character varying)::text", restored)
        for reasons in (spec['exclusionReasons'][:-1], spec['exclusionReasons'] + ['OTHER']):
            with self.assertRaisesRegex(ValueError, 'differs from Flyway'):
                loader.restored_exclusion_check(dict(spec, exclusionReasons=reasons))

    def test_unit_provenance_without_guessed_links(self):
        counts = loader.inventory_provenance(self.meta, self.rows)
        self.assertEqual(counts, dict(registeredLegacyUnassigned=12, generatedAssigned=74,
                                     q4Shared=1124, legacyShared=84, rescheduleShared=1,
                                     slotsWithUnboundUnits=1023, servicesWithUnboundUnits=12))
        units = self.rows['service_slot_units']
        physical = next(u for u in units if u['equipment_id'])
        for change in (dict(capacity=physical['capacity']+1), dict(equipment_id=None)):
            bad = [dict(u, **change) if u is physical else u for u in units]
            with self.assertRaises(ValueError):
                loader.inventory_provenance(self.meta, dict(self.rows, service_slot_units=bad))

    def test_generated_equipment_matches_service_and_not_legacy_stock(self):
        import install_demo_data as installer
        assets = self.index['vendor_equipment']
        registry = json.loads((ROOT/'transactions/maintenance.json').read_bytes())['vendor_equipment']
        for asset in registry:
            for key in ('vendor_id','name','capacity','compatibility_group'):
                self.assertEqual(asset[key], assets[asset['id']][key])
        generated = set()
        for unit in self.rows['service_slot_units']:
            if not unit['equipment_id']:
                continue
            asset = assets[unit['equipment_id']]
            generated.add(asset['id'])
            service = self.index['service_slots'][unit['slot_id']]['service_id']
            self.assertEqual(installer.equipment_description(service, unit['unit_number']),
                             (asset['name'], asset['compatibility_group']))
        self.assertEqual(len(generated), 74)
        self.assertEqual(len({(a['vendor_id'],a['name']) for a in assets.values()}), len(assets))
        bad = [dict(a, compatibility_group='INVALID') if a['id'] in generated else a for a in assets.values()]
        with self.assertRaisesRegex(ValueError, 'compatibility mismatch'):
            loader.inventory_provenance(self.meta, dict(self.rows, vendor_equipment=bad))

    def test_resource_classification(self):
        units = self.rows['service_slot_units']
        unknown = [x for x in units if x['equipment_id'] is None]
        self.assertEqual(1023, len({x['slot_id'] for x in unknown}))
        self.assertEqual(475, sum(x['booked_count'] for x in unknown))
        for unit in units:
            if unit['equipment_id'] is not None:
                asset = self.index['vendor_equipment'][unit['equipment_id']]
                self.assertLessEqual(unit['capacity'], asset['capacity'])

    def test_persistent_vs_unexpired_capacity(self):
        # The expiry listener releases Redis, never another customer's committed reservation.
        cutoff = self.meta['draft_evaluation_at']
        holds = [b for b in self.rows['bookings'] if b['status']=='PENDING_PAYMENT']
        self.assertEqual(len(holds),4)
        self.assertTrue(all(b['hold_expires_at']<cutoff for b in holds))
        self.assertEqual(sum(s['booked_count'] for s in self.rows['service_slots']),760)

    def test_host_profile_never_changes_cli_mode(self):
        import install_demo_data as installer
        parser = installer.build_parser()
        for mode, flags in [('legacy', ['--replace', '--dry-run']), ('unified', ['--unified'])]:
            args = parser.parse_args(flags)
            installer.validate_host_profile(args, None)
            installer.validate_host_profile(args, mode)
            for invalid in ('', 'unknown', 'legacy' if mode == 'unified' else 'unified'):
                with self.assertRaisesRegex(ValueError, 'DANASEA_DEMO_PROFILE'):
                    installer.validate_host_profile(args, invalid)
            self.assertEqual(args.unified, mode == 'unified')
            self.assertFalse(args.apply)

    def test_reconstructed_contacts_and_document_origin(self):
        summary = loader.validate_demo_documents(self.meta, self.rows)
        self.assertEqual((298, 21, 227), tuple(summary[k] for k in
                         ('contactSnapshots', 'sourceInvoices', 'demoInvoices')))
        self.assertEqual(summary['states'], dict(PAID=246, PARTIAL_REFUND=2, NO_CAPTURE=28,
                         CANCELLED_FULL_REFUND=20, CANCELLED_NO_REFUND=2))
        for rec in self.meta['demo_documents']['orders'].values():
            self.assertCountEqual(rec['reconstructed'], ['contact_email', 'contact_name', 'contact_phone'])

    def test_reject_document_corruption(self):
        orders = self.rows['master_orders']
        docs = self.rows['invoices']
        cancelled = next(o for o in orders if o['payment_status'] == 'REFUNDED')
        refunds = self.rows['refunds']
        for table, changed, reason in [
                ('master_orders', [dict(orders[0], contact_email=None)] + orders[1:], 'contact'),
                ('invoices', docs + docs[:1], 'Duplicate'),
                ('invoices', docs + [dict(docs[0], master_order_id=cancelled['id'])], 'misplaced'),
                ('invoices', docs[:-1] + [dict(docs[-1], pdf_url='invalid')], 'receipt'),
                ('invoices', [dict(docs[0], updated_at=None)] + docs[1:], 'Source invoice'),
                ('refunds', [dict(refunds[0], amount=refunds[0]['amount']-1)] + refunds[1:], 'cash')]:
            with self.subTest(reason=reason), self.assertRaisesRegex(ValueError, reason):
                loader.validate_demo_documents(self.meta, {**self.rows, table: changed})

    def test_inventory_origin_does_not_claim_supply_channel(self):
        origin = self.meta['equipment_provenance']
        self.assertEqual((12, 74), (len(origin['legacy_registry']), len(origin['schedule_generator'])))
        self.assertIsNone(origin['supply_channel'])
        with self.assertRaisesRegex(ValueError, 'equipment origin'):
            loader.inventory_provenance(dict(self.meta, equipment_provenance=dict(origin, supply_channel='vendor')),
                                        self.rows)

    def test_danabeach_identity_is_fixed_in_both_profiles(self):
        import os
        from unittest.mock import patch
        from install_demo_data import load_fixtures
        uid = '865a115c-d7f9-5ebd-a36b-1834a590177a'
        email = 'vender_1@danasea.test'
        vendor = '27afde91-58fd-5daa-b9fa-7f93f00135f0'
        legacy, _, _ = load_fixtures()
        with patch.dict(os.environ, clear=True):
            _, unified = loader.load()
            os.environ['DEMO_DANABEACH_EMAIL'] = 'ignored@example.invalid'
            _, configured = loader.load()
        for profile in (legacy, unified, configured):
            matches = [u for u in profile['users'] if u['id'] == uid or u['email'].casefold() == email]
            self.assertEqual([(u['id'], u['email'], u['role']) for u in matches], [(uid, email, 'VENDOR')])
            self.assertEqual([(v['id'], v['user_id']) for v in profile['vendors']
                              if v['id'] == vendor or v['user_id'] == uid], [(vendor, uid)])
