"""Merged Legacy and Q4 snapshot for a fresh, isolated PostgreSQL database."""
import os
from q4_profile import SEED_HASHES, seed_query, reserve_and_consume
from datetime import date
from install_demo_data import (
    PROTECTED_LEGACY_REFERENCES,
    PROTECTED_TABLES,
    RESET_INVENTORY_SQL,
    ownership_target,
    protected_references,
    verify_backup,
    write_pending_receipt,
)
import sys
import uuid
import hashlib
import json
import re
import subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parent
SEED={'users':('id',),'vendors':('id',),'categories':('id',),'category_safety_rules':('category_slug',),
      'system_configs':('key',),'commission_rules':('rule_code',)}
TABLES = """
 users vendors categories category_safety_rules system_configs commission_rules
 services service_options service_images service_safety_documents vendor_documents vendor_equipment
 service_slots service_slot_units service_slot_options service_operating_schedules service_operating_schedule_slots
 bookings booking_items booking_item_allocations master_orders sub_orders payments refunds invoices
 sub_order_disruptions sub_order_reschedule_proposals discount_codes discount_redemptions vendor_fault_compensations
 settlements settlement_line_items payout_requests reviews notifications checkin_tokens
 conversations messages disputes recently_vieweds wishlists equipment_maintenance vendor_role_applications
 flash_sale_campaigns flash_sales flash_sale_hold_requests flash_sale_allocations
""".split()
REPORT_SQL="""
SELECT jsonb_build_object(
 'inventory',jsonb_build_object(
  'unassignedEquipment',(SELECT count(*) FROM vendor_equipment e WHERE NOT EXISTS
       (SELECT 1 FROM service_slot_units u WHERE u.equipment_id=e.id)),
  'linkedUnits',(SELECT count(*) FROM service_slot_units WHERE equipment_id IS NOT NULL),
  'sharedUnitsWithoutEquipment',(SELECT count(*) FROM service_slot_units WHERE equipment_id IS NULL),
  'bookedSeatsWithoutEquipment',(SELECT coalesce(sum(booked_count),0) FROM service_slot_units WHERE equipment_id IS NULL)),
 'counts',jsonb_build_object(
  'master_orders',(SELECT count(*) FROM master_orders),'sub_orders',(SELECT count(*) FROM sub_orders),
  'settlements',(SELECT count(*) FROM settlements),'settlement_line_items',(SELECT count(*) FROM settlement_line_items),
  'payout_requests',(SELECT count(*) FROM payout_requests),'reviews',(SELECT count(*) FROM reviews),
  'vendor_documents',(SELECT count(*) FROM vendor_documents),'service_slots',(SELECT count(*) FROM service_slots),
  'flash_sale_campaigns',(SELECT count(*) FROM flash_sale_campaigns),'flash_sales',(SELECT count(*) FROM flash_sales),
  'flash_sale_allocations',(SELECT count(*) FROM flash_sale_allocations)),
 'committedSeats',(SELECT sum(booked_count) FROM service_slots),
 'pendingHoldSeats',(SELECT sum(coalesce((SELECT sum(a.allocated_seats) FROM booking_item_allocations a
      WHERE a.booking_item_id=b.id),b.quantity)) FROM booking_items b JOIN bookings g ON g.id=b.booking_id
      WHERE g.status IN ('PENDING_PAYMENT','HOLD') AND NOT b.capacity_released),
 'timeouts',(SELECT count(*) FROM sub_orders WHERE status='CANCELLED' AND cancellation_reason='PAYMENT_TIMEOUT'),
 'money',jsonb_build_object(
  'order_total',(SELECT sum(total_amount) FROM master_orders),
  'paid',(SELECT sum(amount) FROM payments WHERE paid_at IS NOT NULL AND is_canonical),
  'captured',(SELECT sum(amount) FROM payments WHERE paid_at IS NOT NULL),
  'net_cash',(SELECT sum(amount) FROM payments WHERE paid_at IS NOT NULL)-(SELECT sum(amount) FROM refunds WHERE status='PROCESSED'),
  'refund',(SELECT sum(amount) FROM refunds WHERE status='PROCESSED'),
  'sub_commission',(SELECT sum(commission_amount) FROM sub_orders),
  'sub_vendor_payout',(SELECT sum(vendor_payout_amount) FROM sub_orders),
  'voucher',(SELECT sum(amount_deducted) FROM discount_redemptions),
  'settlement_gross',(SELECT sum(gross_amount) FROM settlements),
  'settlement_commission',(SELECT sum(commission_amount) FROM settlements),
  'settlement_net',(SELECT sum(net_payable_amount) FROM settlements),
  'paid_vendor_requests',(SELECT sum(amount) FROM payout_requests WHERE status='PAID'),
  'all_vendor_requests',(SELECT sum(amount) FROM payout_requests),
  'flash_subsidy',(SELECT sum(subsidy_amount) FROM flash_sale_allocations WHERE state='CONSUMED')),
 'monthly',(SELECT jsonb_agg(to_jsonb(x) ORDER BY period_month) FROM (
   SELECT to_char(period_start,'YYYY-MM') AS period_month,count(*) periods,sum(gross_amount) gross,
          sum(commission_amount) commission,sum(net_payable_amount) vendor_net
   FROM settlements GROUP BY 1) x))
"""

def require(ok,message):
    if not ok:
        raise ValueError(message)

def lit(value):
    return "'"+value.replace("'","''")+"'"

def as_json(value):
    return lit(json.dumps(value,ensure_ascii=False,separators=(',',':')))+'::jsonb'

def digest(rows):
    data = json.dumps(rows, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    return hashlib.sha256(data.encode()).hexdigest()

def restored_exclusion_check(spec):
    """PG17 re-parses pg_dump's text[] cast as a cast on each varchar literal."""
    reasons = spec['exclusionReasons']
    require(reasons and all(re.fullmatch('[A-Z_]+', x) for x in reasons), 'Invalid exclusion list')
    literals = ', '.join(f"{lit(x)}::character varying" for x in reasons)
    original = ("CHECK (((excluded_reason IS NULL) OR ((excluded_reason)::text = ANY "
                f"((ARRAY[{literals}])::text[]))))")
    # Bind both exact renderings to the same reviewed Flyway CHECK.
    require(hashlib.md5(original.encode(), usedforsecurity=False).hexdigest() == spec['constraintFingerprint'],
            'V81 exclusion list differs from Flyway')
    casts = ', '.join(f"({lit(x)}::character varying)::text" for x in reasons)
    return ("CHECK (((excluded_reason IS NULL) OR ((excluded_reason)::text = ANY "
            f"(ARRAY[{casts}]))))")


def inventory_provenance(meta, rows):
    """Distinguish registry membership, slot assignment and anonymous capacity."""
    from datetime import datetime
    from install_demo_data import load_fixtures, resolve_reschedule_schedule, RESCHEDULE_SERVICE_ID, equipment_description

    legacy, _, _ = load_fixtures()
    anchors = {item['id']: item for item in legacy['service_slot_units']}
    registry = json.loads((ROOT / meta['files']['vendor_equipment']).read_bytes())['vendor_equipment']
    assets = {x['id']: x for x in rows['vendor_equipment']}
    registered = {x['id'] for x in registry}
    origin = meta['equipment_provenance']
    require(origin['legacy_registry'] == sorted(registered)
            and origin['schedule_generator'] == sorted(set(assets) - registered)
            and origin['supply_channel'] is None, 'Unsupported equipment origin')
    for asset in registry:
        stored = assets.get(asset['id'])
        require(stored and all(stored[k] == asset[k] for k in ('vendor_id', 'capacity', 'compatibility_group')),
                'Legacy equipment ownership or specifications changed')

    slots = {s['id']: s for s in rows['service_slots']}
    vendors = {s['id']: s['vendor_id'] for s in rows['services']}
    target = resolve_reschedule_schedule(datetime.fromisoformat(meta['draft_evaluation_at']))
    proposed = {p['proposed_slot_id'] for p in rows['sub_order_reschedule_proposals']}
    old_counts = {c['id']: c for c in meta['corrections'] if c['table'] == 'service_slot_units'}
    linked, shared_slots, shared_services = set(), set(), set()
    q4, seen_anchors, rescheduled = [], set(), 0
    for unit in rows['service_slot_units']:
        slot = slots[unit['slot_id']]
        service = slot['service_id']
        require(slot['inventory_type'] == 'SHARED_CAPACITY_UNITS', 'Unit outside shared inventory')
        asset_id = unit['equipment_id']
        if asset_id is not None:
            asset = assets.get(asset_id)
            expected = uuid.uuid5(uuid.UUID(service), 'demo-equipment:' + str(unit['unit_number']))
            require(asset and asset_id == str(expected) and asset['vendor_id'] == vendors[service]
                    and asset['capacity'] == unit['capacity'], 'Physical assignment mismatch')
            require((asset['name'], asset['compatibility_group']) ==
                    equipment_description(service, unit['unit_number']), 'Equipment compatibility mismatch')
            linked.add(asset_id)
            continue
        require(not unit['equipment_blocked'], 'Unassigned unit cannot be equipment-blocked')
        shared_slots.add(slot['id'])
        shared_services.add(service)
        uid = unit['id']
        if uid in anchors:
            require(all(unit[k] == anchors[uid][k] for k in ('slot_id','unit_number','capacity')),
                    'Legacy unit differs from its booking anchor')
            seen_anchors.add(uid)
        elif uid == target['target_unit_id']:
            require(slot['id'] == target['target_slot_id'] and slot['id'] in proposed
                    and service == RESCHEDULE_SERVICE_ID and unit['unit_number'] == 1,
                    'Unexpected reschedule unit')
            rescheduled += 1
        else:
            # Reverse only the recorded occupancy correction on a copy for source verification.
            source = dict(unit)
            if uid in old_counts:
                change = old_counts[uid]
                require(change['corrected'] == {'booked_count': unit['booked_count']},
                        'Unexplained Q4 capacity change')
                source['booked_count'] = change['previous']['booked_count']
            q4.append(source)
    require(digest(sorted(q4, key=lambda u: u['id'])) == meta['q4_source_checksums']['service_slot_units'],
            'Q4 unit provenance mismatch')
    require(seen_anchors == set(anchors) and rescheduled == 1 and set(assets) - linked == registered,
            'Missing or unaccounted equipment or units')
    return dict(registeredLegacyUnassigned=len(registered), generatedAssigned=len(linked),
                q4Shared=len(q4), legacyShared=len(anchors), rescheduleShared=rescheduled,
                slotsWithUnboundUnits=len(shared_slots), servicesWithUnboundUnits=len(shared_services))


def validate_settlement_holds(meta, rows):
    """Reconstruct the correction ledger without modifying closed periods."""
    from decimal import Decimal, ROUND_HALF_UP
    active = {d['sub_order_id'] for d in rows['disputes'] if d['status'] in ('OPEN', 'UNDER_REVIEW')}
    orders = {s['id']: s for s in rows['sub_orders']}
    periods = {s['id']: s for s in rows['settlements']}
    expected = {}
    for line in rows['settlement_line_items']:
        if line['excluded_reason'] not in (None, 'NONE'):
            continue
        order = orders[line['sub_order_id']]
        disputed = order['id'] in active
        if not disputed and order['commission_rate'] == line['commission_rate']:
            continue
        period = periods[line['settlement_id']]
        require(period['status'] == 'FINALIZED', 'Unprotected settlement correction')
        gross = Decimal(str(line['gross_amount']))
        fee = (gross * Decimal(str(order['commission_rate']))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
        eligible = Decimal(0) if disputed else gross - fee
        original = Decimal(str(line['net_amount']))
        expected[line['id']] = (period['id'], order['id'], 'ACTIVE_DISPUTE' if disputed else 'RATE_CORRECTION',
                                original, eligible, original - eligible)
    holds = meta['settlement_holds']
    actual = {h['line_id']: (h['settlement_id'], h['sub_order_id'], h['reason'],
                             *(Decimal(str(h[k])) for k in ('original_net', 'eligible_net', 'withhold')))
              for h in holds}
    require(len(actual) == len(holds) and actual == expected, 'Settlement hold mismatch')
    frozen = {v[0] for v in expected.values()}
    require(len(frozen) == 1 and not any(p['settlement_id'] in frozen and p['status'] == 'PAID'
                                        for p in rows['payout_requests']), 'Invalid frozen payout')
    period = periods[next(iter(frozen))]
    requests = [p for p in rows['payout_requests'] if p['settlement_id'] == period['id']
                and p['status'] != 'REJECTED']
    require(len(requests) == 1 and requests[0]['status'] == 'APPROVED'
            and requests[0]['vendor_id'] == period['vendor_id']
            and requests[0]['amount'] == period['net_payable_amount'], 'Frozen request does not match period')
    # An active dispute holds the entire historical line, including any rate delta.
    # Never subtract the same commission correction a second time.
    totals = {reason: sum(h['withhold'] for h in holds if h['reason'] == reason)
              for reason in ('ACTIVE_DISPUTE', 'RATE_CORRECTION')}
    blocked = requests[0]['amount']
    require(0 <= sum(totals.values()) <= blocked, 'Invalid correction amount')
    return dict(settlement=period['settlement_code'], payout=requests[0]['payout_code'],
                blocked=blocked, dispute=totals['ACTIVE_DISPUTE'], separateRateDelta=totals['RATE_CORRECTION'],
                provisionalBalance=blocked-sum(totals.values()), disbursableNow=0, posted=False)


def validate_review_coverage(meta, rows):
    from datetime import datetime
    spec = meta['review_coverage']
    added = set(spec['added_ids'])
    reviews = rows['reviews']
    source = [x for x in reviews if x['id'] not in added]
    require(len(source) == spec['source_count'] and digest(source) == spec['source_sha256'],
            'Source reviews changed')
    eligible = {s['id']: s for s in rows['sub_orders'] if s['status'] == 'COMPLETED'}
    owners = {m['id']: m['customer_id'] for m in rows['master_orders']}
    require(len(eligible) == spec['eligible'] and spec['target_percent'] == 75
            and len(reviews) == (3 * len(eligible) + 3) // 4
            and len(added) == len(spec['added_ids']) == len(reviews) - len(source)
            and len({x['id'] for x in reviews}) == len({x['sub_order_id'] for x in reviews}) == len(reviews),
            'Invalid review coverage or duplicate')
    for x in reviews:
        sub = eligible.get(x['sub_order_id'])
        require(sub and x['customer_id'] == owners[sub['master_order_id']]
                and (x['vendor_id'], x['service_id']) == (sub['vendor_id'], sub['service_id'])
                and 1 <= x['rating'] <= 5 and x['comment'].strip() and len(x['comment']) <= 2000,
                'Invalid review relationship or content')
        if x['id'] in added:
            require(datetime.fromisoformat(sub['checked_in_at']) <= datetime.fromisoformat(x['created_at'])
                    <= datetime.fromisoformat(meta['draft_evaluation_at']), 'Invalid demo review time')


def validate_demo_documents(meta, rows):
    """Keep reconstructed contact fields separate from original evidence."""
    from collections import Counter, defaultdict
    spec = meta['demo_documents']
    ledger = spec['orders']
    orders = rows['master_orders']
    require(set(ledger) == {o['id'] for o in orders}, 'Incomplete document ledger')
    users = {x['id']: x for x in rows['users']}
    bookings = {x['id']: x for x in rows['bookings']}
    items = {x['id']: x for x in rows['booking_items']}
    services = {x['id']: x for x in rows['services']}
    subs = {x['id']: x for x in rows['sub_orders']}
    totals = Counter()
    for sub in subs.values():
        item = items[sub['booking_item_id']]
        owner = ledger[sub['master_order_id']]['customer_id']
        require(bookings[item['booking_id']]['customer_id'] == owner
                and item['service_id'] == sub['service_id']
                and item['vendor_id'] == services[sub['service_id']]['vendor_id'] == sub['vendor_id'],
                'Document sub-order relationship mismatch')
        totals[sub['master_order_id']] += sub['final_amount']
    captures = {}
    for pay in rows['payments']:
        if pay['is_canonical']:
            key = pay['master_order_id']
            require(key not in captures and pay['paid_at'], 'Ambiguous document capture')
            captures[key] = pay
    refunds = defaultdict(list)
    for refund in rows['refunds']:
        if refund['status'] == 'PROCESSED':
            key = subs[refund['sub_order_id']]['master_order_id']
            require(key in captures and refund['payment_id'] == captures[key]['id'], 'Refund capture mismatch')
            refunds[key].append(refund)
    invoices = rows['invoices']
    by_order = {i['master_order_id']: i for i in invoices}
    source = set(spec['source_invoice_ids'])
    require(len(by_order) == len(invoices) == len({i['invoice_number'] for i in invoices})
            and set(by_order) == {o['id'] for o in orders if o['payment_status'] == 'PAID'},
            'Duplicate or misplaced invoice')
    originals = [i for i in invoices if i['id'] in source]
    require(len(originals) == len(source) and digest(originals) == spec['source_invoice_sha256'],
            'Source invoice changed')
    before = []
    states = Counter()
    fields = {'contact_name':'full_name', 'contact_email':'email', 'contact_phone':'phone'}
    for order in orders:
        key = order['id']
        entry = ledger[key]
        user = users[order['customer_id']]
        require(user['role'] == 'CUSTOMER' and user['id'] == entry['customer_id']
                == bookings[order['booking_id']]['customer_id'] and key in totals
                and totals[key] == order['total_amount'], 'Contact owner or order total mismatch')
        original = order.copy()
        for col in entry['reconstructed']:
            require(col in fields and order[col] == user[fields[col]], 'Reconstructed contact mismatch')
            original[col] = None
        require(all(order[col] and order[col].strip() for col in fields), 'Incomplete contact')
        before.append(original)
        p = captures.get(key)
        status = order['payment_status']
        gross = p['amount'] if p else 0
        returned = sum(f['amount'] for f in refunds[key])
        require((p is None) == (status == 'UNPAID') and 0 <= returned <= gross
                and (not p or (gross == totals[key] and p['status'] ==
                     ('REFUNDED' if status == 'REFUNDED' else 'SUCCESS'))), 'Unreconciled capture')
        require(entry['payment_id'] == (p['id'] if p else None)
                and entry['refund_ids'] == sorted(f['id'] for f in refunds[key])
                and (entry['captured_vnd'], entry['refunded_vnd'], entry['net_vnd'])
                == (gross, returned, gross-returned), 'Document cash mismatch')
        doc = by_order.get(key)
        if doc:
            require(status == 'PAID' and order['status'] != 'CANCELLED' and returned < gross
                    and doc['id'] == entry['invoice_id'], 'Invoice ownership mismatch')
            state = 'PARTIAL_REFUND' if returned else 'PAID'
            if doc['id'] in source:
                require(entry['invoice_origin'] == 'SOURCE', 'Source invoice misclassified')
            else:
                uid = str(uuid.uuid5(uuid.UUID(key), 'danasea:internal-demo-invoice:v1'))
                require(entry['invoice_origin'] == 'DEMO_CAPTURE' and doc['id'] == uid
                        and doc['invoice_number'] == 'SYNTHETIC-INV-' + uid.upper()
                        and doc['issued_at'] == doc['created_at'] == doc['updated_at'] == p['paid_at']
                        and doc['pdf_url'] is None, 'Invalid synthetic receipt')
        else:
            require(entry['invoice_id'] is None and entry['invoice_origin'] is None,
                    'Unexpected invoice reference')
            state = {'REFUNDED':'CANCELLED_FULL_REFUND', 'NO_REFUND':'CANCELLED_NO_REFUND',
                     'UNPAID':'NO_CAPTURE'}[status]
            require((not p or order['status'] == 'CANCELLED')
                    and returned == (gross if status == 'REFUNDED' else 0), 'Incorrect refund state')
        require(entry['state'] == state, 'Incorrect document state')
        states[state] += 1
    require(digest(before) == spec['source_order_sha256'], 'Non-contact order history changed')
    return dict(contactSnapshots=len(orders), sourceInvoices=len(source),
                demoInvoices=len(invoices)-len(source), states=dict(states))


def load():
    meta = json.loads((ROOT/'unified.json').read_text(encoding='utf8'))
    rows = {}
    for filename in sorted(set(meta['files'].values())):
        src = (ROOT / filename).resolve()
        require(src.is_relative_to(ROOT), 'File outside DB_Demo')
        group = json.loads(src.read_text(encoding='utf8'))['unified']
        require(not group.keys() & rows.keys(), 'Duplicate table')
        rows.update(group)
    require(set(rows)==set(TABLES)==set(meta['counts']), 'Missing table')
    for k,v in rows.items():
        require(len(v)==meta['counts'][k] and digest(v)==meta['checksums'][k], 'Fixture mismatch: '+k)
    meta['document_summary'] = validate_demo_documents(meta, rows)
    identities=sorted([[r[k] for k in ('id','role','email','full_name')] for r in rows['users']])
    require(digest(identities)==meta['identity_sha256'], 'Unexpected account identities')
    archive = json.loads((ROOT/meta['files']['reviews']).read_bytes())['showcase_unified']
    require(digest(archive)==meta['archive_sha256'], 'Archive checksum mismatch')
    meta['archived_count']=len(archive)
    subs = {r['id'] for r in rows['sub_orders']}
    require(len(archive) == len({r['id'] for r in archive}) == 435
            and all(r['sub_order_id'] not in subs for r in archive)
            and not {r['id'] for r in archive}.intersection(r['id'] for r in rows['reviews']),
            'Invalid showcase archive')
    require(all(r['sub_order_id'] in subs for r in rows['reviews']), 'Orphan transactional review')
    meta["inventory_provenance"] = inventory_provenance(meta, rows)
    validate_review_coverage(meta, rows)
    # Preserve historic overruns without granting any additional entitlement.
    from collections import Counter
    used = Counter((x['discount_code_id'], x['customer_id']) for x in rows['discount_redemptions'])
    limits = {x['id']:x['max_uses_per_user'] for x in rows['discount_codes']}
    exhausted = sorted([code, buyer, n, limits[code]] for (code,buyer),n in used.items()
                       if limits[code] is not None and n>limits[code])
    require(exhausted == sorted(meta['historic_limit_exceptions']), 'Voucher redemption history changed')
    meta['payout_reconciliation'] = validate_settlement_holds(meta, rows)
    return meta,rows

FINANCE = """
 (SELECT sum(total_amount) FROM master_orders)=441932500 AND
 (SELECT sum(amount) FROM payments WHERE paid_at IS NOT NULL AND is_canonical)=412192500 AND
 (SELECT sum(amount) FROM refunds WHERE status='PROCESSED')=28175000 AND
 (SELECT sum(net_payable_amount) FROM settlements)=326406500
"""

def temp_tables(rows):
    result={}
    statements=[]
    for table in TABLES:
        records=rows[table]
        keys=sorted(records[0])
        require(all(set(r)==set(keys) for r in records),'Inconsistent columns in '+table)
        require(all(re.fullmatch('[a-z][a-z0-9_]*',k) for k in keys),'Invalid fixture column')
        cols=','.join('"'+key+'"' for key in keys)
        statements.append(f"""CREATE TEMP TABLE fixture_{table} ON COMMIT DROP AS
          SELECT {cols} FROM jsonb_populate_recordset(NULL::public.{table},{as_json(records)});""")
        result[table]=(keys,cols)
    return result,'\n'.join(statements)

def key_projection(table,keys):
    return "jsonb_build_array("+','.join('"'+x+'"' for x in keys)+")::text"

def replace_delete_order(reviewed):
    truncated = {'flash_sale_allocations', 'flash_sale_hold_requests', 'flash_sales', 'flash_sale_campaigns'}
    remaining = set(reviewed['classification']) - set(PROTECTED_TABLES) - truncated
    deps = {(fk['child'].removeprefix('public.'), fk['parent'].removeprefix('public.'))
            for fk in reviewed['schema']['foreignKeys']}
    deps.update((child, parent) for child, _, parent in PROTECTED_LEGACY_REFERENCES)
    order = []
    while remaining:
        ready = sorted(t for t in remaining if not any(c in remaining and c != t and p == t for c, p in deps))
        require(bool(ready), 'Unreviewed cyclic replacement dependencies')
        order.extend(ready)
        remaining.difference_update(ready)
    return sorted(truncated), order


def wrapped(meta,rows,db,apply,hashes,replace_existing=False):
    reviewed=json.loads((ROOT/'expected_database_schema.json').read_bytes())
    spec=reviewed['unifiedMigration']
    require(meta['flyway'][spec['version']]==[spec['script'],spec['checksum']], 'V81 mismatch')
    # Demo-only freeze: a post-close dispute cannot be represented by rewriting a
    # FINALIZED weekly settlement. Never release its payout without a reviewed correction.
    frozen,={str(uuid.UUID(h['settlement_id'])) for h in meta['settlement_holds']}
    shape,setup=temp_tables(rows)
    preflight=[]
    equal=[]
    inserts=[]
    flash_guard='flash_sale_allocation_guard'
    # Also checked by V77 on every INSERT. An unchanged installation never
    # attempts to reserve the allocation a second time.
    preflight.append("""IF EXISTS (
         SELECT 1 FROM fixture_flash_sale_allocations a
         JOIN fixture_flash_sales f ON f.id=a.flash_sale_id
         WHERE f.status<>'ENABLED' OR clock_timestamp()<f.starts_at OR clock_timestamp()>=f.ends_at
       ) THEN RAISE EXCEPTION 'Fresh import blocked by V77: allocation outside the live sale window'; END IF;""")
    for table in TABLES:
        keys,cols=shape[table]
        if replace_existing and table in ('category_safety_rules', 'system_configs', 'commission_rules'):
            natural = SEED[table]
            nat = ','.join('"'+k+'"' for k in natural)
            preflight.append(f"""IF EXISTS (SELECT {nat} FROM fixture_{table} EXCEPT SELECT {nat} FROM public.{table})
                THEN RAISE EXCEPTION 'Missing protected policy row in {table}'; END IF;""")
            continue
        if replace_existing and table in ('users', 'vendors', 'categories'):
            pub = (f"(SELECT {cols} FROM public.{table} t WHERE EXISTS (SELECT 1 FROM fixture_{table} f WHERE f.id=t.id) "
                   f"OR NOT EXISTS (SELECT 1 FROM pg_temp.demo_reset_keep k WHERE k.table_name={lit(table)} AND k.id=t.id))")
            same=(f'NOT EXISTS (({pub} EXCEPT ALL SELECT {cols} FROM fixture_{table}) '
                  f'UNION ALL (SELECT {cols} FROM fixture_{table} EXCEPT ALL {pub}))')
        else:
            same=(f'NOT EXISTS ((SELECT {cols} FROM public.{table} EXCEPT ALL SELECT {cols} FROM fixture_{table}) '
                  f'UNION ALL (SELECT {cols} FROM fixture_{table} EXCEPT ALL SELECT {cols} FROM public.{table}))')
        equal.append(same)
        if table in ('category_safety_rules', 'system_configs', 'commission_rules'):
            # Keep DB-assigned identities. Match all policy fields in both directions.
            policy = ','.join('"'+k+'"' for k in keys if k not in ('id','created_at','updated_at'))
            equal[-1] = (f'NOT EXISTS ((SELECT {policy} FROM public.{table} EXCEPT ALL SELECT {policy} FROM fixture_{table}) '
                         f'UNION ALL (SELECT {policy} FROM fixture_{table} EXCEPT ALL SELECT {policy} FROM public.{table}))')
            preflight.append(f"IF NOT ({equal[-1]}) THEN RAISE EXCEPTION 'Unexpected seed data in {table}'; END IF;")
            continue
        if table in SEED:
            if not replace_existing:
                preflight.append(f"""IF ({seed_query(table)}) IS DISTINCT FROM '{SEED_HASHES[table]}'
                    THEN RAISE EXCEPTION 'Unexpected seed data in {table}'; END IF;""")
                natural=SEED[table]
                expr=key_projection(table,natural)
                expect=meta['baseline'][table]
                preflight.append(f"""IF (SELECT coalesce(jsonb_agg(x ORDER BY x),'[]'::jsonb)
                  FROM (SELECT {expr} x FROM public.{table}) keys) IS DISTINCT FROM {as_json(expect)}
                  THEN RAISE EXCEPTION 'Unexpected existing rows in {table}'; END IF;""")
            if table=='categories':
                # Base categories use fixed IDs. Treat the whole set in one statement for the self-FK.
                sets=','.join(f'"{k}"=EXCLUDED."{k}"' for k in keys if k!='id')
                inserts.append(f'INSERT INTO public.{table} ({cols}) SELECT {cols} FROM fixture_{table} ON CONFLICT (id) DO UPDATE SET {sets};')
                continue
            join=' AND '.join(f't."{k}"=f."{k}"' for k in SEED[table])
            sets=','.join(f'"{k}"=f."{k}"' for k in keys if k not in SEED[table])
            inserts.append(f'UPDATE public.{table} t SET {sets} FROM fixture_{table} f WHERE {join};')
            inserts.append(f'INSERT INTO public.{table} ({cols}) SELECT {cols} FROM fixture_{table} f WHERE NOT EXISTS (SELECT 1 FROM public.{table} t WHERE {join});')
        else:
            if not replace_existing:
                preflight.append(f"IF EXISTS(SELECT 1 FROM public.{table}) THEN RAISE EXCEPTION 'Non-empty {table}'; END IF;")
            if table=='flash_sale_allocations':
                inserts.append(reserve_and_consume(keys, cols, 'fixture_flash_sale_allocations'))
            elif table == 'checkin_tokens':
                # Preserve historical check-ins without restoring usable ticket material.
                inserts.append(f"""INSERT INTO public.checkin_tokens ({cols},qr_token_hash)
                    SELECT {cols},encode(sha256(uuid_send(gen_random_uuid())),'hex')
                    FROM fixture_checkin_tokens;""")
            else:
                inserts.append(f'INSERT INTO public.{table} ({cols}) SELECT {cols} FROM fixture_{table};')
    inserts.append(
        "UPDATE public.discount_codes d SET spent_budget = COALESCE(("
        "SELECT SUM(r.amount_deducted) FROM public.discount_redemptions r "
        "WHERE r.discount_code_id = d.id), 0);"
    )
    password_rows=[dict(id=key,password_hash=value) for key,value in hashes.items()]
    password_filter = 'WHERE u.id=r.id' if replace_existing else 'WHERE u.id=r.id AND u.password_hash IS NULL'
    password_sql = (f'UPDATE public.users u SET password_hash=r.password_hash '
                    f'FROM jsonb_to_recordset({as_json(password_rows)}) AS r(id uuid,password_hash text) '
                    f'{password_filter};')
    if not replace_existing:
        inserts.append(password_sql)
    checks=[]
    for table in TABLES:
        if replace_existing and table in ('category_safety_rules', 'system_configs', 'commission_rules'):
            continue
        if replace_existing and table in ('users', 'vendors', 'categories'):
            checks.append(
                f"IF (SELECT count(*) FROM public.{table})<>({len(rows[table])}+(SELECT count(*) FROM pg_temp.demo_reset_keep k "
                f"WHERE k.table_name={lit(table)} AND NOT EXISTS (SELECT 1 FROM fixture_{table} f WHERE f.id=k.id))) "
                f"THEN RAISE EXCEPTION 'Unexpected count: {table}'; END IF;"
            )
        else:
            checks.append(f"IF (SELECT count(*) FROM public.{table})<>{len(rows[table])} THEN RAISE EXCEPTION 'Unexpected count: {table}'; END IF;")

    lock_tables = sorted(reviewed['classification']) if replace_existing else ['flyway_schema_history', *TABLES]
    setup_keep_and_wipe = ''
    verify_protected = ''
    historical_sql = HISTORICAL_CHECKS.replace('DRAFT_DATE', date.fromisoformat(meta['draft_evaluation_at'][:10]).isoformat())
    if replace_existing:
        truncated, delete_order = replace_delete_order(reviewed)
        id_tables = {table['name'].removeprefix('public.') for table in reviewed['schema']['tables']
                     if any(column[:3] == ['id', 'uuid', True] for column in table['columns'])}
        for extra in sorted(set(reviewed['classification']) - set(PROTECTED_TABLES) - set(TABLES)):
            equal.append(f'NOT EXISTS (SELECT 1 FROM public.{extra})')
        refs = protected_references(reviewed)
        ref_loops = []
        for child, col, parent in refs:
            ref_loops.append(f"""IF EXISTS (SELECT 1 FROM public.{child} c JOIN pg_temp.demo_reset_keep k
                ON k.table_name={lit(child)} AND k.id=c.id WHERE c."{col}" IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM public.{parent} p WHERE p.id=c."{col}"))
                THEN RAISE EXCEPTION 'Protected configuration contains a dangling reference in {child}'; END IF;
              WITH added AS (INSERT INTO pg_temp.demo_reset_keep SELECT DISTINCT {lit(parent)},p.id
                FROM public.{child} c JOIN pg_temp.demo_reset_keep k ON k.table_name={lit(child)} AND k.id=c.id
                JOIN public.{parent} p ON p.id=c."{col}" ON CONFLICT DO NOTHING RETURNING id)
              SELECT count(*) INTO step_count FROM added;
              added_count := added_count + step_count;""")
        protected_tables = [t for t in PROTECTED_TABLES if t != 'flyway_schema_history']
        snapshot_expr = ('md5(jsonb_build_array(' +
                         ','.join(f"(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.{t} t)"
                                  for t in protected_tables) + ')::text)')
        wipes = [f"TRUNCATE TABLE {','.join('public.'+t for t in truncated)};"]
        for table in delete_order:
            if table == 'categories':
                wipes.append(
                    "UPDATE public.categories t SET parent_id=NULL "
                    "WHERE NOT EXISTS (SELECT 1 FROM pg_temp.demo_reset_keep k WHERE k.table_name='categories' AND k.id=t.id) "
                    "AND NOT EXISTS (SELECT 1 FROM fixture_categories f WHERE f.id=t.id);"
                )
            if table in ('users', 'vendors', 'categories'):
                wipes.append(
                    f"DELETE FROM public.{table} t WHERE NOT EXISTS (SELECT 1 FROM pg_temp.demo_reset_keep k "
                    f"WHERE k.table_name={lit(table)} AND k.id=t.id) AND NOT EXISTS (SELECT 1 FROM fixture_{table} f WHERE f.id=t.id);"
                )
            elif table in id_tables:
                wipes.append(
                    f"DELETE FROM public.{table} t WHERE NOT EXISTS (SELECT 1 FROM pg_temp.demo_reset_keep k "
                    f"WHERE k.table_name={lit(table)} AND k.id=t.id);"
                )
            else:
                wipes.append(f"DELETE FROM public.{table};")
        setup_keep_and_wipe = f"""
CREATE TEMP TABLE demo_reset_keep(table_name text NOT NULL,id uuid NOT NULL,PRIMARY KEY(table_name,id)) ON COMMIT DROP;
DO $keep$ DECLARE added_count int; step_count int; BEGIN
  {''.join(f"INSERT INTO pg_temp.demo_reset_keep SELECT {lit(t)},id FROM public.{t};" for t in protected_tables)}
  INSERT INTO pg_temp.demo_reset_keep SELECT 'categories',c.id FROM public.categories c
    JOIN public.category_safety_rules r ON r.category_slug=c.slug ON CONFLICT DO NOTHING;
  LOOP
    added_count := 0;
    {' '.join(ref_loops)}
    EXIT WHEN added_count = 0;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.users t JOIN pg_temp.demo_reset_keep k ON k.table_name='users' AND k.id=t.id
      JOIN fixture_users f ON lower(t.email)=lower(f.email) AND t.id<>f.id) THEN
    RAISE EXCEPTION 'Protected fixture natural-key conflict in users';
  END IF;
  IF EXISTS (SELECT 1 FROM public.categories t JOIN pg_temp.demo_reset_keep k ON k.table_name='categories' AND k.id=t.id
      JOIN fixture_categories f ON t.slug=f.slug AND t.id<>f.id) THEN
    RAISE EXCEPTION 'Protected fixture natural-key conflict in categories';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vendors t JOIN pg_temp.demo_reset_keep k ON k.table_name='vendors' AND k.id=t.id
      JOIN fixture_vendors f ON (t.user_id=f.user_id OR t.vendor_code=f.vendor_code) AND t.id<>f.id) THEN
    RAISE EXCEPTION 'Protected fixture natural-key conflict in vendors';
  END IF;
END $keep$;"""
        inserts = [f"protected_before := {snapshot_expr};", *wipes, *inserts]
        verify_protected = f"IF {snapshot_expr} IS DISTINCT FROM protected_before THEN RAISE EXCEPTION 'Protected configuration changed'; END IF;"
        historical_sql = historical_sql.replace(
            "SELECT 1 FROM vendors v WHERE (rating_count::bigint, rating_avg)",
            "SELECT 1 FROM vendors v WHERE NOT EXISTS (SELECT 1 FROM pg_temp.demo_reset_keep k WHERE k.table_name='vendors' AND k.id=v.id AND NOT EXISTS (SELECT 1 FROM fixture_vendors f WHERE f.id=v.id)) AND (rating_count::bigint, rating_avg)",
        )
    same=' AND '.join(equal)
    declare_protected = "DECLARE protected_before text;" if replace_existing else ""
    rotate_passwords = password_sql if replace_existing else ""

    return rf"""
\set VERBOSITY terse
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL search_path=pg_catalog,public;
SET LOCAL standard_conforming_strings=on;
SET LOCAL client_encoding='UTF8';
SET LOCAL log_min_error_statement='panic';
SET LOCAL log_statement='none';
SET LOCAL log_min_duration_statement=-1;
SET LOCAL log_min_duration_sample=-1;
SET LOCAL log_transaction_sample_rate=0;
SET LOCAL statement_timeout='90s';
SET LOCAL lock_timeout='10s';
DO $exclusive$ BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended(current_database(),359))
 OR EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
            AND pid<>pg_backend_pid() AND backend_type='client backend')
 THEN RAISE EXCEPTION 'Concurrent session on isolated demo database'; END IF;
END $exclusive$;
LOCK TABLE {','.join('public.'+t for t in lock_tables)} IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $guard$ BEGIN
  IF ({RESET_INVENTORY_SQL})::jsonb IS DISTINCT FROM {as_json(reviewed['schema'])}
  OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.settlement_line_items'::regclass
    AND conname='chk_settlement_line_items_exclusion' AND convalidated
    AND (md5(pg_get_constraintdef(oid))={lit(spec['constraintFingerprint'])}
         OR pg_get_constraintdef(oid)={lit(restored_exclusion_check(spec))}))
  THEN RAISE EXCEPTION 'Schema or trigger fingerprint mismatch'; END IF;
  IF current_setting('server_version_num')::int/10000<>17
     OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
         JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled='O')<>18
  THEN RAISE EXCEPTION 'Unexpected PostgreSQL version or trigger state'; END IF;
  IF current_database()<>{lit(db)}
     OR (SELECT jsonb_object_agg(version,jsonb_build_array(script,checksum))
         FROM public.flyway_schema_history WHERE success AND version IS NOT NULL)
        IS DISTINCT FROM {as_json(meta['flyway'])}
     OR EXISTS (SELECT 1 FROM public.flyway_schema_history WHERE NOT success)
  THEN RAISE EXCEPTION 'Unexpected database or migration fingerprint'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.flash_sale_allocations'::regclass
                AND tgname='{flash_guard}' AND tgenabled='O')
  THEN RAISE EXCEPTION 'Unexpected allocation trigger state'; END IF;
END $guard$;
{setup}
{setup_keep_and_wipe}
CREATE TEMP TABLE fixture_result(mode text) ON COMMIT DROP;
DO $import$ {declare_protected} BEGIN
 IF {same} THEN
   INSERT INTO fixture_result VALUES ('unchanged');
 ELSE
   {' '.join(preflight)}
   {' '.join(inserts)}
   {verify_protected}
   INSERT INTO fixture_result VALUES ('imported');
 END IF;
 {rotate_passwords}
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.payout_requests'::regclass
                 AND conname='demo_pending_settlement_correction') THEN
   ALTER TABLE public.payout_requests ADD CONSTRAINT demo_pending_settlement_correction
      CHECK (settlement_id <> '{frozen}'::uuid OR status <> 'PAID');
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.payout_requests'::regclass
   AND conname='demo_pending_settlement_correction' AND convalidated
   AND pg_get_constraintdef(oid) = $expected$CHECK (((settlement_id <> '{frozen}'::uuid) OR ((status)::text <> 'PAID'::text)))$expected$)
 THEN RAISE EXCEPTION 'Missing settlement hold'; END IF;
 IF NOT ({same}) THEN RAISE EXCEPTION 'Stored fixture differs from expected rows'; END IF;
 {' '.join(checks)}
END $import$;
SET CONSTRAINTS ALL IMMEDIATE;
{historical_sql}
DO $reconcile$ BEGIN
 IF NOT ({FINANCE}) THEN
   RAISE EXCEPTION 'Fixture financial totals differ from the accepted snapshot';
 END IF;
END $reconcile$;
SELECT jsonb_build_object('mode',(SELECT mode FROM fixture_result),'report',({REPORT_SQL}));
{'COMMIT' if apply else 'ROLLBACK'};
"""

HISTORICAL_CHECKS="""
DO $history$ BEGIN
 IF EXISTS(
   SELECT 1 FROM flash_sale_allocations a
   LEFT JOIN flash_sales f ON f.id=a.flash_sale_id
   LEFT JOIN bookings b ON b.id=a.booking_id
   LEFT JOIN booking_items i ON i.id=a.booking_item_id
   LEFT JOIN sub_orders s ON s.booking_item_id=i.id
   WHERE f.id IS NULL OR b.id IS NULL OR i.id IS NULL OR s.id IS NULL
     OR a.state<>'CONSUMED' OR b.status<>'CONFIRMED' OR a.customer_id<>b.customer_id
     OR i.booking_id<>b.id OR f.option_id<>i.option_id OR f.service_id<>i.service_id
     OR a.created_at<f.starts_at OR a.created_at>=f.ends_at
     OR a.original_unit_price<>f.original_unit_price OR a.unit_subsidy<>f.unit_subsidy
     OR a.original_amount<>a.original_unit_price*a.quantity OR a.subsidy_amount<>a.unit_subsidy*a.quantity
     OR a.customer_payable<>s.final_amount OR a.vendor_receivable<>s.vendor_payout_amount
     OR a.commission_amount<>s.commission_amount OR a.subsidy_amount<>s.platform_discount_amount
     OR a.platform_contribution<>a.commission_amount-a.subsidy_amount
 ) OR EXISTS (
    SELECT f.id FROM flash_sales f JOIN flash_sale_allocations a ON a.flash_sale_id=f.id
    GROUP BY f.id HAVING sum(a.quantity)>f.quota OR sum(a.subsidy_amount)>f.budget
 ) OR EXISTS (
    SELECT f.id FROM flash_sales f JOIN flash_sale_allocations a ON a.flash_sale_id=f.id
    GROUP BY f.id,a.customer_id HAVING sum(a.quantity)>f.max_per_user
 ) THEN RAISE EXCEPTION 'Historical Flash Sale consistency failure'; END IF;
 IF EXISTS (
    SELECT 1 FROM reviews r LEFT JOIN sub_orders s ON s.id=r.sub_order_id
      LEFT JOIN master_orders m ON m.id=s.master_order_id
    WHERE s.id IS NULL OR m.id IS NULL OR s.status<>'COMPLETED'
      OR r.created_at < greatest(s.created_at,s.checked_in_at)
      OR (r.customer_id,r.vendor_id,r.service_id) IS DISTINCT FROM (m.customer_id,s.vendor_id,s.service_id)
 ) THEN RAISE EXCEPTION 'Invalid review relationship'; END IF;
 IF EXISTS (SELECT 1 FROM services s WHERE (rating_count::bigint, avg_rating) IS DISTINCT FROM
     (SELECT row(count(*),coalesce(round(avg(rating),2),0)) FROM reviews WHERE service_id=s.id AND is_visible))
 OR EXISTS (SELECT 1 FROM vendors v WHERE (rating_count::bigint, rating_avg) IS DISTINCT FROM
     (SELECT row(count(*),coalesce(round(avg(rating),2),0)) FROM reviews WHERE vendor_id=v.id AND is_visible))
 OR EXISTS (SELECT 1 FROM notifications n LEFT JOIN master_orders m ON m.id=n.related_entity_id
     WHERE n.related_entity_type='ORDER' AND n.user_id IS DISTINCT FROM m.customer_id)
 OR EXISTS (SELECT 1 FROM service_slot_units u JOIN service_slots s ON u.slot_id=s.id
     JOIN services c ON c.id=s.service_id LEFT JOIN vendor_equipment e ON e.id=u.equipment_id
     WHERE s.inventory_type IS DISTINCT FROM 'SHARED_CAPACITY_UNITS'
        OR (u.equipment_id IS NOT NULL AND (e.vendor_id IS DISTINCT FROM c.vendor_id OR u.capacity>e.capacity)))
 OR EXISTS (SELECT 1 FROM equipment_maintenance m WHERE affected_slots<>(
     SELECT count(DISTINCT s.id) FROM service_slot_units u JOIN service_slots s ON u.slot_id=s.id
     WHERE u.equipment_id=m.equipment_id AND s.date+s.start_time<m.ends_at AND s.date+s.end_time>m.starts_at))
 OR EXISTS (SELECT 1 FROM payments WHERE (paid_at IS NOT NULL) IS DISTINCT FROM is_canonical)
 OR EXISTS (SELECT 1 FROM payments WHERE is_canonical GROUP BY master_order_id HAVING count(*)>1)
 OR EXISTS (SELECT 1 FROM master_orders m WHERE total_amount<>(
       SELECT sum(final_amount) FROM sub_orders WHERE master_order_id=m.id))
 OR EXISTS (SELECT 1 FROM sub_orders WHERE subtotal_amount<>unit_price*quantity
       OR discount_amount<>platform_discount_amount+vendor_discount_amount
       OR final_amount<>subtotal_amount-discount_amount
       OR commission_basis_amount<>subtotal_amount-vendor_discount_amount
       OR commission_amount<>round(commission_basis_amount*commission_rate,2)
       OR vendor_payout_amount<>commission_basis_amount-commission_amount)
 OR EXISTS (SELECT 1 FROM refunds f JOIN payments p ON f.payment_id=p.id
       JOIN sub_orders s ON s.id=f.sub_order_id WHERE s.master_order_id<>p.master_order_id)
 OR EXISTS (SELECT 1 FROM settlement_line_items l JOIN settlements s ON s.id=l.settlement_id
       JOIN sub_orders o ON o.id=l.sub_order_id WHERE o.vendor_id<>s.vendor_id OR
       (l.excluded_reason IS NOT NULL AND (l.gross_amount,l.net_amount,l.commission_amount)<>(0,0,0))
       OR (l.excluded_reason IS NULL AND (l.commission_amount<>round(l.gross_amount*l.commission_rate,2)
       OR l.net_amount<>l.gross_amount-l.commission_amount)))
 OR EXISTS (SELECT 1 FROM settlements s LEFT JOIN LATERAL (
       SELECT coalesce(sum(l.gross_amount),0) g,coalesce(sum(l.commission_amount),0) c
       FROM settlement_line_items l WHERE l.settlement_id=s.id AND l.excluded_reason IS NULL) x ON true
       WHERE (x.g,x.c) IS DISTINCT FROM (s.gross_amount,s.commission_amount))
 OR EXISTS (SELECT 1 FROM settlements s JOIN sub_orders o ON o.vendor_id=s.vendor_id
     JOIN service_slots t ON o.slot_id=t.id
     LEFT JOIN settlement_line_items l ON l.settlement_id=s.id AND l.sub_order_id=o.id
     WHERE s.status='DRAFT' AND t.date<=s.period_end
       AND o.status IN ('COMPLETED','CHECKED_IN','NO_SHOW','REFUNDED','PARTIALLY_REFUNDED')
       AND NOT EXISTS (SELECT 1 FROM settlement_line_items f JOIN settlements p ON p.id=f.settlement_id
          WHERE f.sub_order_id=o.id AND p.status IN ('FINALIZED','PAID')
          AND coalesce(f.excluded_reason,'NONE') IN ('NONE','FULL_REFUND'))
       AND (l.id IS NULL OR l.refund_amount IS DISTINCT FROM
          (SELECT coalesce(sum(amount),0) FROM refunds WHERE sub_order_id=o.id AND status='PROCESSED')
          OR l.excluded_reason IS DISTINCT FROM CASE WHEN o.status='REFUNDED' THEN 'FULL_REFUND'
             WHEN DATE 'DRAFT_DATE'<=t.date+7 THEN 'DISPUTE_WINDOW_OPEN' END))
 OR EXISTS(SELECT 1 FROM booking_items b LEFT JOIN service_slots t ON t.id=b.slot_id
     WHERE t.id IS NULL OR (t.date,t.start_time,t.service_id) IS DISTINCT FROM (b.booking_date,b.booking_time,b.service_id))
 OR EXISTS(SELECT 1 FROM checkin_tokens q JOIN sub_orders o ON o.id=q.sub_order_id
     JOIN vendors v ON v.id=o.vendor_id WHERE q.used_at IS NOT NULL AND
     (q.used_at IS DISTINCT FROM o.checked_in_at OR q.used_at>q.expires_at OR q.used_at<q.created_at
      OR q.used_by_vendor_staff_id IS DISTINCT FROM v.user_id))
 OR EXISTS(SELECT 1 FROM service_slots WHERE booked_count>capacity OR booked_count<0)
 OR EXISTS(SELECT 1 FROM service_slot_units WHERE booked_count>capacity OR booked_count<0)
 OR EXISTS(SELECT 1 FROM discount_codes c WHERE c.used_count<>(select count(*) from discount_redemptions d where d.discount_code_id=c.id))
 OR EXISTS(SELECT 1 FROM discount_codes c WHERE c.spent_budget<>coalesce((select sum(d.amount_deducted) from discount_redemptions d where d.discount_code_id=c.id),0))
 OR EXISTS(SELECT 1 FROM payout_requests p LEFT JOIN settlements s ON s.id=p.settlement_id WHERE p.vendor_id IS DISTINCT FROM s.vendor_id)
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.flash_sale_allocations'::regclass AND tgname='flash_sale_allocation_guard' AND tgenabled='O')
 THEN RAISE EXCEPTION 'Merged data failed integrity checks'; END IF;
 IF EXISTS (SELECT 1 FROM sub_orders s LEFT JOIN master_orders m ON s.master_order_id=m.id
      LEFT JOIN booking_items i ON i.id=s.booking_item_id LEFT JOIN service_slots t ON s.slot_id=t.id
      WHERE m.id IS NULL OR i.id IS NULL OR t.id IS NULL OR
      (i.booking_id,i.service_id,i.vendor_id,i.slot_id) IS DISTINCT FROM (m.booking_id,s.service_id,s.vendor_id,s.slot_id))
 OR EXISTS (SELECT 1 FROM reviews r LEFT JOIN users u ON u.id=r.customer_id LEFT JOIN services s ON s.id=r.service_id
      LEFT JOIN vendors v ON v.id=r.vendor_id WHERE u.id IS NULL OR v.id IS NULL OR s.id IS NULL OR s.vendor_id<>v.id)
 OR EXISTS (SELECT 1 FROM service_operating_schedule_slots os JOIN service_slots s ON s.id=os.slot_id
      LEFT JOIN service_operating_schedules a ON a.service_id=s.service_id
      WHERE a.service_id IS NULL OR s.date<a.starts_on OR s.date>a.ends_on)
 OR EXISTS (SELECT 1 FROM settlements s WHERE s.net_payable_amount<>coalesce((SELECT sum(net_amount)
      FROM settlement_line_items l WHERE l.settlement_id=s.id AND coalesce(l.excluded_reason,'NONE')='NONE'),0)
      + coalesce(s.safety_rebate_amount,0)-coalesce(s.vendor_fault_compensation_deducted_amount,0))
 OR EXISTS (SELECT 1 FROM settlement_line_items WHERE coalesce(excluded_reason,'NONE')='NONE'
      GROUP BY sub_order_id HAVING count(*)>1)
 OR EXISTS (SELECT 1 FROM booking_item_allocations a LEFT JOIN service_slot_units u USING(slot_id,unit_number)
      WHERE u.id IS NULL)
 OR EXISTS (SELECT 1 FROM service_slot_units u WHERE booked_count<>(SELECT coalesce(sum(a.allocated_seats),0)
      FROM booking_item_allocations a JOIN booking_items b ON b.id=a.booking_item_id
      JOIN bookings g ON g.id=b.booking_id WHERE g.status IN ('CONFIRMED','COMPLETED')
      AND u.slot_id=a.slot_id AND u.unit_number=a.unit_number AND NOT b.capacity_released))
 OR EXISTS (SELECT 1 FROM service_slots s WHERE s.inventory_type='PERSON_LIMIT' AND booked_count<>
      (SELECT coalesce(sum(quantity),0) FROM booking_items b JOIN bookings g ON g.id=b.booking_id WHERE b.slot_id=s.id AND NOT b.capacity_released AND g.status IN ('CONFIRMED','COMPLETED')))
 OR EXISTS (SELECT 1 FROM sub_orders s JOIN booking_items b ON b.id=s.booking_item_id
      JOIN master_orders m ON m.id=s.master_order_id WHERE
      (s.status='PENDING' AND m.status<>'PENDING_PAYMENT')
      OR (s.status IN ('CONFIRMED','COMPLETED','PENDING','PARTIALLY_REFUNDED') AND b.capacity_released))
 OR EXISTS (SELECT 1 FROM service_slots s WHERE s.inventory_type='SHARED_CAPACITY_UNITS' AND booked_count<>
      (SELECT coalesce(sum(booked_count),0) FROM service_slot_units WHERE slot_id=s.id))
 OR EXISTS (SELECT 1 FROM users WHERE (email LIKE '%@danasea.com' OR id='865a115c-d7f9-5ebd-a36b-1834a590177a')
             AND password_hash IS NULL)
 THEN RAISE EXCEPTION 'Invalid ownership, schedules, inventory or financial relationships'; END IF;

 IF EXISTS (SELECT 1 FROM sub_orders s JOIN master_orders m ON m.id=s.master_order_id
            WHERE s.status='CANCELLED' AND m.payment_status='UNPAID' AND s.cancellation_reason IS NULL)
 THEN RAISE EXCEPTION 'Unclassified unpaid cancellation'; END IF;
END $history$;
"""

def password_hashes(rows,password):
    import bcrypt
    return {u['id']:bcrypt.hashpw(password,bcrypt.gensalt(rounds=10,prefix=b'2a')).decode('ascii')
            for u in rows['users'] if u['email'].endswith('@danasea.com') or u['id']=='865a115c-d7f9-5ebd-a36b-1834a590177a'}

def run(args):
    require(not (args.cleanup or args.db_password_stdin),
            'Use --unified [--replace] --dry-run or --apply with environment credentials')
    if args.validate_only:
        meta, rows = load()
        print(json.dumps(dict(profile='unified', transaction='NOT_STARTED',
                              documents=meta['document_summary'], inventory=meta['inventory_provenance'],
                              rows=sum(map(len, rows.values())), schemaVersion='81')))
        return
    if args.replace:
        require(len(args.database)<=63 and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]{0,62}', args.database),
                'Invalid database identifier')
    else:
        require(len(args.database)<=63 and re.fullmatch(r'danasea_unified_[a-z0-9_]+', args.database),
                'Expected isolated danasea_unified_* database')
    require(not args.apply or args.ownership_file, 'Use --ownership-file outside the repository for a backup and receipt')
    meta,rows=load()
    pw=(sys.stdin.readline().rstrip('\r\n') if args.demo_password_stdin else os.environ.get('DEMO_USER_PASSWORD','')).encode()
    require(12<=len(pw)<=72, 'DEMO_USER_PASSWORD must be 12 to 72 UTF-8 bytes')
    hashes=password_hashes(rows,pw)
    require(len(hashes)==35,'Expected 35 password accounts')
    sql=wrapped(meta,rows,args.database,args.apply,hashes,replace_existing=args.replace)
    cmd=['psql','-X','-w','-qAt','-v','ON_ERROR_STOP=1','-U',args.user,'-d',args.database]
    if args.docker_container:
        require(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*',args.docker_container),'Invalid container')
        cmd=['docker','exec','-i',args.docker_container,*cmd]
    else:
        cmd.extend(['-h',args.host,'-p',str(args.port)])
    env={k:v for k,v in os.environ.items() if not k.startswith('DEMO_')}
    if args.apply:
        receipt_path = args.ownership_file.resolve()
        require(not receipt_path.is_relative_to(ROOT.parent) and not args.ownership_file.is_symlink()
                and not receipt_path.exists(), 'Use a fresh receipt path outside the repository')
        archive = args.backup_file or receipt_path.with_suffix('.dump')
        if not args.backup_file:
            prefix = ['docker','exec','-i',args.docker_container] if args.docker_container else []
            target = ['-U',args.user,'-d',args.database]
            if not args.docker_container:
                target.extend(['-h',args.host,'-p',str(args.port)])
            with os.fdopen(os.open(archive, os.O_CREAT|os.O_WRONLY|os.O_EXCL, 0o600),'wb') as f:
                subprocess.run(prefix+['pg_dump','-Fc','-w',*target],stdout=f,stderr=subprocess.PIPE,
                               env=env,check=True,timeout=120)
                f.flush()
                os.fsync(f.fileno())
        verify_backup(archive,args.docker_container)
        with archive.open('rb') as f:
            checksum=hashlib.file_digest(f,'sha256').hexdigest()
        receipt={'target':ownership_target(args),'backup_sha256':checksum,
                 'package_sha256':hashlib.sha256((ROOT/'MANIFEST.sha256').read_bytes()).hexdigest()}
        write_pending_receipt(receipt_path.with_suffix(receipt_path.suffix+'.pending'),receipt)
    proc=subprocess.run(cmd,input=sql.encode(),capture_output=True,env=env,timeout=240)
    if proc.returncode:
        msg=proc.stderr.decode(errors='replace')
        err=re.search(r'ERROR: +([^\n]+)',msg)
        raise ValueError('Import failed: '+(err[1][:140] if err else 'check connection and permissions'))
    result=json.loads(proc.stdout)
    result['profile'] = 'unified'
    result['documents'] = meta['document_summary']
    result['inventoryProvenance'] = meta['inventory_provenance']
    result['reviewParents']={'valid':len(rows['reviews']),'showcase':meta['archived_count']}
    result['adjustments']={'departures':len(meta['departures']), 'kajin':meta['kajin'],
        'historicVoucherExceptions':len(meta['historic_limit_exceptions']),
        'suppressedGenerated':len(meta['suppressed_empty_generated'])}
    result.update(transaction='COMMITTED' if args.apply else 'ROLLED_BACK',rows=sum(map(len,rows.values())),tables=len(rows))
    result['totalVerifiedInDb']=result['rows']
    result['snapshotSeatsIncludingPending']=result['report']['committedSeats']+result['report']['pendingHoldSeats']
    result['payoutReconciliation'] = meta['payout_reconciliation']
    result['heldForCorrection']=sum(h['withhold'] for h in meta['settlement_holds'])
    result['provisionalNetAfterCorrection']=result['report']['money']['settlement_net']-result['heldForCorrection']
    frozen={h['settlement_id'] for h in meta['settlement_holds']}
    result['blockedPayoutAmount']=sum(p['amount'] for p in rows['payout_requests']
                                      if p['settlement_id'] in frozen and p['status'] in ('APPROVED','REQUESTED'))
    if args.apply:
        write_pending_receipt(receipt_path,dict(receipt,result=result))
        receipt_path.with_suffix(receipt_path.suffix+'.pending').unlink()
    print(json.dumps(result,ensure_ascii=False,indent=2))
