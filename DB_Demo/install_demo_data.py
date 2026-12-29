from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime, time, timedelta, timezone
from pathlib import Path
import argparse
import copy
import getpass
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import uuid

ROOT = Path(__file__).resolve().parent
BASE_DIR = ROOT / 'base' if (ROOT / 'base').is_dir() else ROOT / 'data'
TRANS_DIR = ROOT / 'transactions' if (ROOT / 'transactions').is_dir() else ROOT / 'data'


BASE_JSON_TABLES = [
    'categories',
    'users',
    'vendors',
    'services',
    'service_options',
    'service_slots',
    'vendor_documents',
    'service_images',
    'service_safety_documents'
]

BASE_TABLES = [
    'categories',
    'users',
    'vendors',
    'services',
    'service_options',
    'service_slots',
    'service_slot_units',
    'vendor_documents',
    'service_images',
    'service_safety_documents'
]
TABLES = BASE_TABLES

TRANSACTION_TABLES = [
    'bookings',
    'booking_items',
    'booking_item_allocations',
    'master_orders',
    'sub_orders',
    'payments',
    'refunds',
    'invoices',
    'settlements',
    'settlement_line_items',
    'payout_requests'
]

ALL_TABLES = BASE_TABLES + TRANSACTION_TABLES

MEDIA_TABLES = {
    'vendor_documents': 'file_url',
    'service_images': 'url',
    'service_safety_documents': 'file_url'
}

REVERSE_CLEANUP_ORDER = [
    'payout_requests',
    'settlement_line_items',
    'settlements',
    'invoices',
    'refunds',
    'payments',
    'sub_orders',
    'master_orders',
    'booking_item_allocations',
    'booking_items',
    'bookings',
    'service_safety_documents',
    'service_images',
    'vendor_documents',
    'service_slot_units',
    'service_slots',
    'service_options',
    'services',
    'vendors',
    'users',
    'categories'
]

FLYWAY_BASELINE_CATEGORIES = {
    'a0000001-0000-0000-0000-000000000001',
    'a0000001-0000-0000-0000-000000000002',
    'a0000001-0000-0000-0000-000000000003',
    'a0000001-0000-0000-0000-000000000004',
    'a0000001-0000-0000-0000-000000000005'
}

LEGACY_CLOUD = 'dbkxwc5gr'
TARGET_CLOUD = 'xmxguqpi'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def lit(value):
    require(isinstance(value, str) and '\0' not in value, 'Unsafe SQL literal')
    return "'" + value.replace("'", "''") + "'"


def jlit(value):
    return lit(json.dumps(value, ensure_ascii=False, separators=(',', ':'))) + '::jsonb'


def source(table, rows):
    require(table in ALL_TABLES or table in EXTENDED_TABLES, f'Unsupported table: {table}')
    return 'jsonb_populate_recordset(NULL::public.' + table + ',' + jlit(rows) + ')'


def manifest():
    manifest_path = ROOT / 'MANIFEST.sha256'
    require(manifest_path.is_file(), 'Missing MANIFEST.sha256')
    lines = manifest_path.read_text(encoding='utf8').splitlines()
    for line in lines:
        if not line.strip():
            continue
        parts = line.split(None, 1)
        require(len(parts) == 2, 'Invalid manifest line')
        digest, relative = parts
        relative = relative.strip()
        path = (ROOT / relative).resolve()
        require(path.is_relative_to(ROOT) and path.is_file() and
                hashlib.sha256(path.read_bytes()).hexdigest() == digest,
                'Manifest mismatch: ' + relative)
    required = {str(p.relative_to(ROOT)).replace('\\', '/') for p in ROOT.rglob('*')
                if p.is_file() and p.suffix in ('.json', '.geojson', '.py', '.sql')}
    require(required == {line.split(None, 1)[1].strip() for line in lines if line.strip()},
            'Manifest coverage mismatch')


def validate_rows(rows):
    expected = dict(categories=12, users=35, vendors=16, services=24,
                    service_options=33, service_slots=24, vendor_documents=25, service_images=72)
    require(all(t in rows and len(rows[t]) == n for t, n in expected.items()), 'Unexpected package counts')
    for service in rows['services']:
        if service.get('weather_sensitive'):
            lat, lon = service.get('latitude'), service.get('longitude')
            require(all(isinstance(value, (int, float)) and not isinstance(value, bool)
                        and math.isfinite(value) for value in (lat, lon))
                    and -90 <= lat <= 90 and -180 <= lon <= 180 and (lat, lon) != (0, 0),
                    f'Missing or invalid weather coordinate: {service["id"]}')
    require('service_safety_documents' in rows, 'Missing safety document dataset')
    ids = [r['id'] for rs in rows.values() for r in rs]
    require(all(str(uuid.UUID(i)) == i for i in ids), 'Invalid fixture UUID')
    require(len(ids) == len(set(ids)), 'Duplicate UUID within package')
    by_table = {t: {r['id'] for r in rs} for t, rs in rows.items()}
    for t, column, parent in [('vendors', 'user_id', 'users'), ('services', 'vendor_id', 'vendors'),
                              ('services', 'category_id', 'categories'), ('service_options', 'service_id', 'services'),
                              ('service_slots', 'service_id', 'services'), ('vendor_documents', 'vendor_id', 'vendors'),
                              ('service_images', 'service_id', 'services'), ('service_safety_documents', 'service_id', 'services')]:
        require(all(r[column] in by_table[parent] for r in rows[t]), 'Orphan fixture: ' + t)
    users = {u['id']: u for u in rows['users']}
    require(all(u['password_hash'] is None and u['email'].endswith('@danasea.test') and
                u['is_email_verified'] is True for u in users.values()), 'Unexpected credential/email activation fixture')
    admin_ids = {u['id'] for u in users.values() if u['role'] == 'ADMIN'}
    require(len(admin_ids) > 0, 'Missing ADMIN user in fixture')
    for v in rows['vendors']:
        require(users[v['user_id']]['role'] == 'VENDOR', 'Vendor owner must be VENDOR')
        require(isinstance(v['bank_account_number'], str) and v['bank_account_number'].isdigit(), 'Bank number must be STRING')
        require(users[v['user_id']]['full_name'] == v['business_name'], 'User/Vendor name mismatch')
        require(v['verification_status'] in ('PENDING', 'APPROVED', 'REJECTED'), 'Invalid vendor verification status')
        require(v['badge_tier'] in ('NONE', 'VERIFIED', 'TOP_RATED'), 'Invalid vendor badge tier')
        if v['verification_status'] == 'APPROVED':
            require(v.get('verified_by') in admin_ids, 'Approved vendor must be verified by an ADMIN user')
            require(v.get('verified_at') is not None, 'Approved vendor must have verified_at')
            if v.get('created_at') and v.get('verified_at'):
                require(v['created_at'] <= v['verified_at'], 'Vendor created_at must not be after verified_at')
            if v.get('verified_at') and v.get('updated_at'):
                require(v['verified_at'] <= v['updated_at'], 'Vendor verified_at must not be after updated_at')
        elif v['verification_status'] == 'PENDING':
            require(v.get('verified_by') is None and v.get('verified_at') is None,
                    'Pending vendor must not have verified_by or verified_at')

    for d in rows['vendor_documents']:
        require(d['status'] in ('PENDING', 'APPROVED', 'REJECTED'), 'Invalid vendor document status')
        if d['status'] == 'APPROVED':
            require(d.get('reviewed_by') in admin_ids, 'Approved vendor document must be reviewed by an ADMIN user')
            require(d.get('reviewed_at') is not None, 'Approved vendor document must have reviewed_at')
            if d.get('created_at') and d.get('reviewed_at'):
                require(d['created_at'] <= d['reviewed_at'], 'Vendor document created_at must not be after reviewed_at')
            if d.get('reviewed_at') and d.get('updated_at'):
                require(d['reviewed_at'] <= d['updated_at'], 'Vendor document reviewed_at must not be after updated_at')
        elif d['status'] == 'PENDING':
            require(d.get('reviewed_by') is None and d.get('reviewed_at') is None,
                    'Pending vendor document must not have reviewed_by or reviewed_at')

    require(len([u for u in rows['users'] if u['role'] == 'ADMIN']) == 4, 'Expected 4 ADMIN users')
    require(len([u for u in rows['users'] if u['role'] == 'VENDOR']) == 16, 'Expected 16 VENDOR users')
    require(len([u for u in rows['users'] if u['role'] == 'CUSTOMER']) == 15, 'Expected 15 CUSTOMER users')
    categories = {c['id']: c for c in rows['categories']}
    needed = {s['id'] for s in rows['services'] if s.get('weather_sensitive') is True or
              categories[s['category_id']].get('requires_safety_cert') is True}
    safety = rows['service_safety_documents']
    require(len(safety) == len(needed) and {d['service_id'] for d in safety} == needed,
            'Safety document coverage differs from category/weather policy')
    for d in safety:
        require(d['status'] in ('PENDING', 'APPROVED', 'REJECTED') and 'doc_type' not in d,
                'Safety document status invalid; no document-type enum exists')
        if d['status'] == 'APPROVED':
            require(d.get('reviewed_by') in admin_ids, 'Approved safety document must be reviewed by an ADMIN user')
            require(d.get('reviewed_at') is not None, 'Approved safety document must have reviewed_at')
            if d.get('created_at') and d.get('reviewed_at'):
                require(d['created_at'] <= d['reviewed_at'], 'Safety document created_at must not be after reviewed_at')
            if d.get('reviewed_at') and d.get('updated_at'):
                require(d['reviewed_at'] <= d['updated_at'], 'Safety document reviewed_at must not be after updated_at')
        elif d['status'] == 'PENDING':
            require(d.get('reviewed_by') is None and d.get('reviewed_at') is None,
                    'Pending safety document must not have reviewed_by or reviewed_at')

    require(all(s['status'] in ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'PAUSED') for s in rows['services']), 'Invalid service status')


def validate_transactions(base, trans):
    rows = dict(base, **trans)
    ids = [r['id'] for rs in rows.values() for r in rs]
    require(len(ids) == len(set(ids)) and all(str(uuid.UUID(i)) == i for i in ids), 'Duplicate/invalid transaction UUID')
    indexes = {t: {r['id']: r for r in rs} for t, rs in rows.items()}
    relations = {
        'bookings': {'customer_id': 'users'},
        'booking_items': {'booking_id': 'bookings', 'service_id': 'services', 'vendor_id': 'vendors', 'slot_id': 'service_slots', 'option_id': 'service_options'},
        'booking_item_allocations': {'booking_item_id': 'booking_items', 'slot_id': 'service_slots'},
        'master_orders': {'booking_id': 'bookings', 'customer_id': 'users'},
        'sub_orders': {'master_order_id': 'master_orders', 'booking_item_id': 'booking_items', 'vendor_id': 'vendors', 'service_id': 'services', 'slot_id': 'service_slots', 'waiver_accepted_by': 'users'},
        'payments': {'master_order_id': 'master_orders'},
        'refunds': {'sub_order_id': 'sub_orders', 'payment_id': 'payments', 'requested_by': 'users'},
        'invoices': {'master_order_id': 'master_orders'},
        'settlements': {'vendor_id': 'vendors'},
        'settlement_line_items': {'settlement_id': 'settlements', 'sub_order_id': 'sub_orders'},
        'payout_requests': {'vendor_id': 'vendors', 'settlement_id': 'settlements', 'processed_by': 'users'}}
    for table, cols in relations.items():
        if table in trans:
            for row in trans[table]:
                require(all(row.get(c) is None or row[c] in indexes[parent] for c, parent in cols.items()), 'Orphan transaction: ' + table)
    if 'booking_item_allocations' in trans:
        item_by_id = {i['id']: i for i in trans['booking_items']}
        sub_by_item = {s['booking_item_id']: s for s in trans['sub_orders']}
        active_allocs = set()
        for a in trans['booking_item_allocations']:
            require(a['allocated_seats'] > 0 and a['unit_number'] > 0, 'Invalid allocation seats or unit')
            require(a['is_private_lock'] is True, 'Demo allocations must be private locks')
            so = sub_by_item[a['booking_item_id']]
            bi = item_by_id[a['booking_item_id']]
            if so['status'] not in ('CANCELLED', 'REFUNDED', 'REJECTED') and not bi.get('capacity_released', False):
                key = (a['slot_id'], a['unit_number'])
                require(key not in active_allocs, f'Conflicting unit allocation on slot {a["slot_id"]} unit {a["unit_number"]}')
                active_allocs.add(key)
    for b in trans['bookings']:
        items = [i for i in trans['booking_items'] if i['booking_id'] == b['id']]
        require(indexes['users'][b['customer_id']]['role'] == 'CUSTOMER' and
                sum(Decimal(i['price']) * i['quantity'] for i in items) == Decimal(b['total_amount']), 'Booking ownership/amount mismatch')
        for i in items:
            slot = indexes['service_slots'][i['slot_id']]
            require(slot['service_id'] == i['service_id'] and slot['date'] == i['booking_date'] and
                    slot['start_time'] == i['booking_time'] and indexes['services'][i['service_id']]['vendor_id'] == i['vendor_id'] and
                    indexes['service_options'][i['option_id']]['service_id'] == i['service_id'], 'Booking item mapping mismatch')
            require(datetime.fromisoformat(b['created_at']) < datetime.fromisoformat(i['booking_date']+'T'+i['booking_time']+'+07:00'), 'Booking created after slot')
    for o in trans['master_orders']:
        b = indexes['bookings'][o['booking_id']]
        subs = [s for s in trans['sub_orders'] if s['master_order_id'] == o['id']]
        require(o['customer_id'] == b['customer_id'] and
                Decimal(o['total_amount']) == Decimal(b['total_amount']) - Decimal(o['discount_amount']) and
                Decimal(o['total_amount']) == sum(Decimal(s['final_amount']) for s in subs),
                'Order ownership/amount mismatch')
    for s in trans['sub_orders']:
        i = indexes['booking_items'][s['booking_item_id']]
        require(all(s[c] == i[c] for c in ('vendor_id', 'service_id', 'slot_id', 'quantity')) and
                indexes['master_orders'][s['master_order_id']]['booking_id'] == i['booking_id'] and
                Decimal(s['unit_price']) == Decimal(i['price']) and
                Decimal(s['subtotal_amount']) == Decimal(s['unit_price']) * s['quantity'], 'Sub-order snapshot mismatch')
        v_disc = Decimal(s.get('vendor_discount_amount', '0.00'))
        p_disc = Decimal(s.get('platform_discount_amount', '0.00'))
        require(v_disc + p_disc == Decimal(s['discount_amount']) and
                Decimal(s['commission_basis_amount']) == Decimal(s['subtotal_amount']) - v_disc,
                'Sub-order discount/commission basis mismatch')
        commission = (Decimal(s['commission_basis_amount']) * Decimal(s['commission_rate'])).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
        require(Decimal(s['commission_amount']) == commission and Decimal(s['vendor_payout_amount']) == Decimal(s['commission_basis_amount']) - commission, 'Commission snapshot mismatch')
    payments_by_order = {}
    for p in trans['payments']:
        payments_by_order.setdefault(p['master_order_id'], []).append(p)
    for p in trans['payments']:
        order = indexes['master_orders'][p['master_order_id']]
        booking = indexes['bookings'][order['booking_id']]
        require(Decimal(p['amount']) == Decimal(order['total_amount']),
                'Payment amount mismatch')
        require(all(p.get(c) is None for c in ('provider_order_id', 'provider_transaction_id', 'raw_webhook_payload', 'webhook_event_id', 'payment_url', 'qr_code_url')), 'Synthetic gateway evidence forbidden')
        valid_states = {
            'SUCCESS': [('PAID', 'CONFIRMED'), ('NO_REFUND', 'CANCELLED')],
            'REFUNDED': [('REFUNDED', 'CANCELLED')],
            'FAILED': [('UNPAID', 'CANCELLED')],
            'PENDING': [('UNPAID', 'PENDING_PAYMENT'), ('UNPAID', 'HOLD')]
        }
        retry_ok = (p['status'] == 'FAILED' and (order['payment_status'], booking['status']) == ('PAID', 'CONFIRMED')
                    and any(o['status'] == 'SUCCESS' for o in payments_by_order[order['id']]))
        require(p['status'] in valid_states and ((order['payment_status'], booking['status']) in valid_states[p['status']] or retry_ok) and
                bool(p['paid_at']) == (p['status'] in ('SUCCESS', 'REFUNDED')), 'Payment/order/booking status contradiction')
    for r in trans['refunds']:
        s = indexes['sub_orders'][r['sub_order_id']]
        p = indexes['payments'][r['payment_id']]
        require(p['master_order_id'] == s['master_order_id'] and p['provider'] == r['provider'] and
                Decimal(r['amount']) == Decimal(s['final_amount']) * Decimal(r['refund_percentage']) / 100, 'Refund payment/amount mismatch')
    for line in trans['settlement_line_items']:
        s = indexes['sub_orders'][line['sub_order_id']]
        require(s['status'] in ('COMPLETED', 'CHECKED_IN', 'PARTIALLY_REFUNDED') and line['excluded_reason'] is None,
                'Settlement contains an ineligible sub-order')
        refund = sum(Decimal(r['amount']) for r in trans['refunds'] if r['sub_order_id'] == s['id'] and r['status'] == 'PROCESSED')
        basis = Decimal(s['commission_basis_amount'])
        gross = basis - (basis * refund / Decimal(s['final_amount'])).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
        commission = (gross * Decimal(s['commission_rate'])).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
        require(indexes['settlements'][line['settlement_id']]['vendor_id'] == s['vendor_id'] and
                [Decimal(line[c]) for c in ('gross_amount', 'refund_amount', 'commission_amount', 'net_amount')] ==
                [gross, refund, commission, gross - commission], 'Settlement line calculation mismatch')
    for s in trans['settlements']:
        lines = [i for i in trans['settlement_line_items'] if i['settlement_id'] == s['id']]
        require(all(Decimal(s[col]) == sum(Decimal(i[item]) for i in lines) for col, item in
                    [('gross_amount', 'gross_amount'), ('commission_amount', 'commission_amount'), ('net_payable_amount', 'net_amount')]), 'Settlement totals mismatch')
        require(sum(Decimal(p['amount']) for p in trans['payout_requests'] if p['settlement_id'] == s['id'] and p['status'] != 'REJECTED') <= Decimal(s['net_payable_amount']), 'Payout exceeds eligible balance')
        require(all(p['vendor_id'] == s['vendor_id'] for p in trans['payout_requests'] if p['settlement_id'] == s['id']), 'Payout vendor mismatch')
    for p in trans['payout_requests']:
        processor = p.get('processed_by')
        if p['status'] in ('APPROVED', 'PAID', 'REJECTED'):
            require(indexes['users'].get(processor, {}).get('role') == 'ADMIN' and p.get('processed_at'),
                    'Processed payout request requires an admin and processed_at')
            require(datetime.fromisoformat(p['processed_at']) >= datetime.fromisoformat(p['created_at']),
                    'Payout processed_at before created_at')
        elif p['status'] == 'REQUESTED':
            require(processor is None and p.get('processed_at') is None,
                    'Pending payout request has processing metadata')


DEFAULT_DEMO_PASSWORD = 'danasea@2026'


def resolve_demo_password(args):
    password = sys.stdin.readline().rstrip('\r\n') if args.demo_password_stdin else os.environ.get('DEMO_USER_PASSWORD')
    if not password and args.replace and not args.demo_password_stdin:
        password = DEFAULT_DEMO_PASSWORD
    if not password and not args.demo_password_stdin and sys.stdin.isatty():
        password = getpass.getpass('Demo account password (hidden; required): ')
    require(password is not None and len(password) >= 12
            and len(password.encode('utf8')) <= 72 and not any(ord(char) < 32 or ord(char) == 127 for char in password),
            'Use the demo replacement default or supply a password of 12+ characters and <=72 UTF-8 bytes '
            'through DEMO_USER_PASSWORD or --demo-password-stdin')
    return password






SLOT_NAMESPACE = uuid.UUID('e3e067fa-e384-51ca-b6be-dc91406f25af')
DEMO_HORIZON_DAYS = 90

NIGHT_SERVICE_SLUGS = frozenset({
    'cau-muc-dem-khue-nguyen',
    'cau-muc-dem-co-bua-toi-danafi',
})

PRIVATE_SERVICE_CONFIG = {
    '88e06f4d-fbb7-5700-a45d-0f6ad1cb0d08': (1, 8),
    '4190046d-112a-5b93-beb2-bcc8b1cd16d4': (4, 2),
    '3758c297-54ff-5887-89bd-62220227570b': (4, 2),
    'c4c56ae2-5f9b-555c-81f1-f0d4c8dd7c1b': (4, 2),
    '2cdfabcf-13a2-550a-8f9e-283aad7053c9': (3, 2),
    '088d874c-a61e-5b58-a7a9-497f32a56901': (3, 2),
    'bf8626cd-2271-59ab-9273-4fdd10eb451e': (7, 2),
    'fd6fced2-812e-56ce-817f-80bb3d0841e9': (2, 5),
    '83ee83c5-c08b-5f6e-924e-db3ceaacd364': (2, 5),
    '160e67fc-f236-5871-9971-5555cf855d02': (15, 1),
    '4b79c4cd-a138-59ca-83c3-d396c1208ac4': (15, 1),
    '508d4dad-4227-527b-9df3-8416dd870c04': (12, 1),
}


def _minutes(value):
    t = time.fromisoformat(value)
    return t.hour * 60 + t.minute


def _clock(minutes):
    return f'{minutes // 60:02d}:{minutes % 60:02d}:00'


def _schedule_for(service, seed):
    start = _minutes(seed['start_time'])
    end = _minutes(seed['end_time'])
    first = (seed['start_time'], seed['end_time'])
    if service['slug'] in NIGHT_SERVICE_SLUGS:
        return [first]
    duration = end - start
    if start >= 12 * 60:
        alternate_start = 8 * 60 if duration > 150 else 8 * 60 + 30
    elif 'sup' in service['slug'] and start <= 6 * 60 + 30:
        alternate_start = 16 * 60 + 30
    else:
        alternate_start = 13 * 60 if duration > 210 else 14 * 60
    alternate_end = alternate_start + duration
    second = (_clock(alternate_start), _clock(alternate_end))
    return sorted([first, second])


def prepare_slots_and_inventory(base_rows, trans_rows):
    for s in base_rows['service_slots']:
        if s['service_id'] in PRIVATE_SERVICE_CONFIG:
            s['inventory_type'] = 'SHARED_CAPACITY_UNITS'
        else:
            s['inventory_type'] = 'PERSON_LIMIT'

    services = base_rows['services']
    slots = base_rows['service_slots']
    by_service = {s['id']: s for s in services}
    schedules = {s['service_id']: (_schedule_for(by_service[s['service_id']], s), s) for s in slots}

    # Some existing fixture bookings reference a deterministic slot from the
    # older calendar. Rebuild only those anchors, using their recorded date.
    existing_ids = {slot['id'] for slot in slots}
    for item in trans_rows['booking_items']:
        slot_id = item['slot_id']
        if slot_id in existing_ids:
            continue
        service_id = item['service_id']
        day, start = item['booking_date'], item['booking_time']
        times, template = schedules[service_id]
        ends = dict(times)
        require(start in ends and slot_id == str(uuid.uuid5(SLOT_NAMESPACE, f'{service_id}|{day}|{start}')),
                'Unexpected derived booking anchor')
        slots.append({'id': slot_id, 'service_id': service_id, 'date': day,
                      'start_time': start, 'end_time': ends[start], 'capacity': template['capacity'],
                      'inventory_type': template['inventory_type'], 'status': 'OPEN', 'booked_count': 0})
        existing_ids.add(slot_id)

    all_units = []
    unit_map = {}
    for s in base_rows['service_slots']:
        if s['inventory_type'] == 'SHARED_CAPACITY_UNITS':
            num_units, unit_cap = PRIVATE_SERVICE_CONFIG[s['service_id']]
            for u in range(1, num_units + 1):
                unit_id = str(uuid.uuid5(SLOT_NAMESPACE, s['id'] + '|unit|' + str(u)))
                unit = {
                    'id': unit_id,
                    'slot_id': s['id'],
                    'unit_number': u,
                    'capacity': unit_cap,
                    'booked_count': 0
                }
                all_units.append(unit)
                unit_map[(s['id'], u)] = unit

    base_rows['service_slot_units'] = all_units

    slot_map = {s['id']: s for s in base_rows['service_slots']}
    allocations = trans_rows['booking_item_allocations']
    allocated_items = {a['booking_item_id'] for a in allocations}
    sub_by_item = {sub['booking_item_id']: sub for sub in trans_rows['sub_orders']}
    committed_bookings = {b['id'] for b in trans_rows['bookings'] if b['status'] == 'CONFIRMED'}
    committed_items = {item['id'] for item in trans_rows['booking_items']
                       if item['booking_id'] in committed_bookings
                       and sub_by_item[item['id']]['status'] in ('CONFIRMED', 'COMPLETED', 'CHECKED_IN', 'IN_PROGRESS', 'PARTIALLY_REFUNDED')
                       and not item.get('capacity_released', False)}

    for slot in slots:
        slot['booked_count'] = 0
    for a in allocations:
        if a['booking_item_id'] in committed_items:
            unit = unit_map[(a['slot_id'], a['unit_number'])]
            unit['booked_count'] += a['allocated_seats']
            slot_map[a['slot_id']]['booked_count'] += a['allocated_seats']
    for item in trans_rows['booking_items']:
        if item['id'] in committed_items - allocated_items:
            slot_map[item['slot_id']]['booked_count'] += item['quantity']
    require(all(0 <= row['booked_count'] <= row['capacity'] for row in slots + all_units),
            'Demo booking commitments exceed slot or unit capacity')


def prepare_slots(base, trans, ownership=None, today=None):
    today = today or datetime.now(timezone(timedelta(hours=7))).date()
    anchors = {item['slot_id'] for item in trans['booking_items']}
    owned_dates = (ownership or {}).get('slotDates', {})
    for slot in base['service_slots']:
        if slot['id'] not in anchors:
            slot['date'] = owned_dates.get(slot['id'], (today + timedelta(days=7)).isoformat())


def validate_identity(identity, database):
    flyway_version = int(identity.get('flyway') or '0')
    require(identity.get('database') == database and identity.get('schema') == 'public' and
            identity.get('failed') == 0 and flyway_version >= 43,
            'Database/schema/Flyway mismatch; Flyway version >= 43 required')


def synchronize_review_metrics(base_rows):
    reviews_file = TRANS_DIR / 'reviews.json'
    if not reviews_file.is_file():
        return
    try:
        reviews = json.loads(reviews_file.read_text(encoding='utf8')).get('reviews', [])
    except Exception:
        return
    from collections import defaultdict
    srv_r = defaultdict(list)
    vnd_r = defaultdict(list)
    for r in reviews:
        if r.get('is_visible', True):
            srv_r[r['service_id']].append(r['rating'])
            vnd_r[r['vendor_id']].append(r['rating'])

    for s in base_rows.get('services', []):
        rates = srv_r.get(s['id'], [])
        if rates:
            s['avg_rating'] = str((Decimal(sum(rates)) / Decimal(len(rates))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))
            s['rating_count'] = len(rates)
        else:
            s['avg_rating'] = '0.00'
            s['rating_count'] = 0

    for v in base_rows.get('vendors', []):
        rates = vnd_r.get(v['id'], [])
        if rates:
            avg = (Decimal(sum(rates)) / Decimal(len(rates))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            v['rating_avg'] = str(avg)
            v['rating_count'] = len(rates)
            v['badge_tier'] = (
                'TOP_RATED' if len(rates) >= 5 and avg >= Decimal('4.5')
                else ('VERIFIED' if len(rates) >= 1 and avg >= Decimal('3.5') else 'NONE')
            )
        else:
            v['rating_avg'] = '0.00'
            v['rating_count'] = 0
            v['badge_tier'] = 'NONE'


def load_fixtures():
    base_records = {t: json.loads((BASE_DIR / f'{t}.json').read_text(encoding='utf8'))['records']
                    for t in BASE_JSON_TABLES}
    base_rows = {t: [copy.deepcopy(r['sqlRow']) for r in rs] for t, rs in base_records.items()}
    validate_rows(base_rows)

    manifest_path = BASE_DIR / 'storage_manifest.json'
    manifest_data = json.loads(manifest_path.read_text(encoding='utf8')) if manifest_path.is_file() else {}

    for table, col in MEDIA_TABLES.items():
        for rec, row in zip(base_records[table], base_rows[table]):
            sha = rec.get('mediaSha256')
            entry = manifest_data.get(sha)
            require(entry and entry.get('sha256') == sha and entry.get('url') == row[col],
                    f"Missing or inconsistent media manifest entry: {table} {row['id']}")

    trans_data = json.loads((TRANS_DIR / 'demo_transactions.json').read_text(encoding='utf8'))
    trans_rows = {t: copy.deepcopy(trans_data[t]) for t in TRANSACTION_TABLES}
    require(trans_data['classification'] == 'DEVELOPMENT_SYNTHETIC', 'Synthetic classification required')

    synchronize_review_metrics(base_rows)
    prepare_slots_and_inventory(base_rows, trans_rows)

    validate_transactions(base_rows, trans_rows)

    return base_rows, trans_rows, manifest_data


def align_payment_attempt_defaults(rows):
    # Match the V52 backfill so fresh installs and migrated fixtures compare identically.
    orders = {o['id']: o for o in rows.get('master_orders', [])}
    bookings = {b['id']: b for b in rows.get('bookings', [])}
    attempts = {}
    for payment in rows.get('payments', []):
        attempts.setdefault(payment['master_order_id'], []).append(payment)

    states = {'PENDING': 'PENDING', 'SUCCESS': 'COMPLETED', 'REFUNDED': 'COMPLETED', 'FAILED': 'FAILED'}
    for order_id, payments in attempts.items():
        order = orders[order_id]
        deadline = order.get('payment_deadline')
        active = None
        canonical = None
        if order['status'] == 'PENDING_PAYMENT':
            pending = [p for p in payments if p['status'] == 'PENDING']
            active = max(pending, key=lambda p: (datetime.fromisoformat(p['created_at']), p['id']), default=None)
            if deadline is None:
                expiries = [p['expires_at'] for p in pending if p.get('expires_at')]
                deadline = min(expiries, key=datetime.fromisoformat, default=None)
                if deadline is not None:
                    order['payment_deadline'] = deadline
        # A subsequent cancellation/refund does not undo the original capture.
        captured = [p for p in payments if p.get('paid_at') and p['status'] in ('SUCCESS', 'REFUNDED')
                    and Decimal(p['amount']) == Decimal(order['total_amount'])]
        require(len(captured) <= 1, 'Ambiguous captured payment')
        if order['status'] == 'CANCELLED' and order.get('payment_status') in ('REFUNDED', 'NO_REFUND'):
            expected = 'REFUNDED' if order['payment_status'] == 'REFUNDED' else 'SUCCESS'
            require(len(captured) == 1 and captured[0]['status'] == expected
                    and bookings[order['booking_id']]['status'] == 'CANCELLED', 'Missing cancelled capture')
            canonical = captured[0]
        elif (order['status'] in ('PAID', 'COMPLETED', 'PARTIALLY_COMPLETED')
                and bookings[order['booking_id']]['status'] == 'CONFIRMED'):
            successful = [p for p in payments if p['status'] == 'SUCCESS' and Decimal(p['amount']) == Decimal(order['total_amount'])]
            canonical = min(successful, key=lambda p: (datetime.fromisoformat(p['paid_at']),
                                                       datetime.fromisoformat(p['created_at']), p['id']), default=None)
        for idx, p in enumerate(sorted(payments, key=lambda row: (datetime.fromisoformat(row['created_at']), row['id'])), start=1):
            p.setdefault('attempt_number', idx)
            p.setdefault('attempt_state', states.get(p['status'], 'TERMINATED'))
            p.setdefault('danasea_deadline_at', deadline if p['status'] == 'PENDING' else None)
            p.setdefault('cancel_status', 'NONE')
            p.setdefault('is_active', p is active)
            p.setdefault('is_canonical', p is canonical)


DISPLAY_CODE_SPECS = (
    ('master_orders', 'order_code', 'ORD'),
    ('sub_orders', 'sub_order_code', 'SUB'),
    ('vendors', 'vendor_code', 'VEN'),
    ('services', 'service_code', 'SRV'),
    ('service_slots', 'slot_code', 'SLOT'),
    ('payments', 'payment_code', 'PAYU'),
    ('refunds', 'refund_code', 'REF'),
    ('settlements', 'settlement_code', 'STL'),
    ('payout_requests', 'payout_code', 'PAYV'),
    ('disputes', 'dispute_code', 'DISP'),
    ('reviews', 'review_code', 'REV'),
    ('vendor_equipment', 'equipment_code', 'EQP'),
    ('ai_itineraries', 'itinerary_code', 'ITIN'),
)


def format_display_code(raw_id, prefix):
    clean = str(raw_id).replace('-', '').lower()
    is_seed = (
        clean.startswith((
            '00010000', '00020000', '00040000', '00050000', '00060000',
            '00080000', '00090000', 'b0010000', 'b0020000', '00000000'
        ))
        or (len(clean) >= 8 and len(set(clean[:8])) <= 2)
    )
    code = (clean[:4] + clean[-4:]) if (is_seed and len(clean) >= 8) else clean[:8]
    return f'{prefix}-{code.upper()}'


def align_schema_defaults(rows, colmap):
    if ('services', 'waiver_required') in colmap:
        for s in rows.get('services', []):
            s.setdefault('waiver_required', False)
            s.setdefault('waiver_version', 1)
    if ('refunds', 'retry_count') in colmap:
        for r in rows.get('refunds', []):
            r.setdefault('retry_count', 0)
    if ('refunds', 'verification_attempts') in colmap:
        for r in rows.get('refunds', []):
            r.setdefault('verification_attempts', 0)
    if ('settlements', 'version') in colmap:
        for s in rows.get('settlements', []):
            s.setdefault('version', 0)
    if ('settlements', 'vendor_fault_compensation_deducted_amount') in colmap:
        for s in rows.get('settlements', []):
            s.setdefault('vendor_fault_compensation_deducted_amount', 0)
    if ('settlements', 'safety_rebate_rate') in colmap:
        for s in rows.get('settlements', []):
            s.setdefault('safety_rebate_rate', 0)
            s.setdefault('safety_rebate_amount', 0)
            s.setdefault('safety_rebate_qualified', False)
            s.setdefault('safety_rebate_note', None)
    if ('service_slots', 'weather_cancelled') in colmap:
        for slot in rows.get('service_slots', []):
            slot.setdefault('weather_cancelled', False)
    if ('service_slot_units', 'equipment_blocked') in colmap:
        for unit in rows.get('service_slot_units', []):
            unit.setdefault('equipment_blocked', False)
    if ('payments', 'attempt_number') in colmap:
        align_payment_attempt_defaults(rows)
    if ('vendors', 'rejection_reason') in colmap:
        for v in rows.get('vendors', []):
            v.setdefault('rejection_reason', None)
    if ('sub_orders', 'actual_slot_id') in colmap:
        for so in rows.get('sub_orders', []):
            so.setdefault('actual_slot_id', None)
            so.setdefault('is_late', False)
            so.setdefault('late_checkin_reason', None)
    if ('services', 'operation_type') in colmap:
        for s in rows.get('services', []):
            s.setdefault('operation_type', 'FIXED_DEPARTURE')
    if ('vendor_departure_cancellations', 'is_incident') in colmap:
        for vdc in rows.get('vendor_departure_cancellations', []):
            vdc.setdefault('is_incident', False)
            vdc.setdefault('incident_type', None)
    if ('payout_requests', 'rejection_reason') in colmap:
        for pr in rows.get('payout_requests', []):
            pr.setdefault('rejection_reason', None)
            pr.setdefault('bank_reference', None)
            pr.setdefault('admin_note', None)
            pr.setdefault('vendor_note', None)
    for table, col, prefix in DISPLAY_CODE_SPECS:
        if (table, col) not in colmap:
            continue
        seen = set()
        for row in rows.get(table, []):
            existing = row.get(col)
            if existing is not None and str(existing).strip():
                seen.add(str(existing).strip().upper())
                continue
            base = format_display_code(row['id'], prefix)
            code = base
            suffix = 2
            while code in seen:
                code = f'{base}-{suffix}'
                suffix += 1
            row[col] = code
            seen.add(code)


class Session:
    def __init__(self, args, readonly=False):
        env = dict(os.environ)
        if getattr(args, 'docker_container', None):
            command = ['docker', 'exec', '-i', args.docker_container, 'psql', '-X', '-w', '-q', '-A', '-t',
                       '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate', '-U', args.user, '-d', args.database]
        else:
            command = ['psql', '-X', '-w', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate',
                       '-h', args.host, '-p', str(args.port), '-U', args.user, '-d', args.database]
            if getattr(args, 'db_password', None):
                env['PGPASSWORD'] = args.db_password
        self.p = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        self.closed = False
        self.send('BEGIN ISOLATION LEVEL SERIALIZABLE' + (' READ ONLY' if readonly else ''))
        self.send("SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='10s'; "
                  "SET LOCAL idle_in_transaction_session_timeout='180s'; SET LOCAL client_encoding='UTF8'; "
                  "SET LOCAL standard_conforming_strings=on; SET LOCAL search_path=pg_catalog,public; SET LOCAL TIME ZONE 'UTC'")

    def send(self, sql):
        self.p.stdin.write((sql + ';\n').encode('utf8'))
        self.p.stdin.flush()

    def query(self, sql):
        self.send(sql)
        output = b''
        while True:
            line = self.p.stdout.readline()
            if not line:
                self.p.wait(timeout=10)
                code = re.findall(r'\b[0-9A-Z]{5}\b', self.p.stderr.read().decode('utf8', errors='replace'))
                raise ValueError('PostgreSQL failed, SQLSTATE=' + (code[-1] if code else 'UNAVAILABLE') + '; SQL execution error')
            output += line
            try:
                return json.loads(output)
            except json.JSONDecodeError:
                pass

    def finish(self, commit=False):
        self.send('COMMIT' if commit else 'ROLLBACK')
        self.p.stdin.close()
        tail = self.p.stdout.read()
        self.p.wait(timeout=15)
        error = self.p.stderr.read()
        self.closed = True
        require(self.p.returncode == 0 and not error and not tail.strip(),
                'Transaction completion uncertain; inspect database before retry')

    def close(self):
        if not self.closed:
            try:
                self.finish(commit=False)
            except Exception:
                self.p.terminate()
                self.p.wait(timeout=10)
            self.closed = True
        for stream in (self.p.stdin, self.p.stdout, self.p.stderr):
            try:
                stream.close()
            except (OSError, ValueError):
                pass


def preflight_audit(session, base_rows, trans_rows):
    identity = session.query(
        "SELECT json_build_object('database',current_database(),'schema',"
        "(SELECT table_schema FROM information_schema.tables WHERE table_schema='public' AND table_name='users'),"
        "'flyway',(SELECT coalesce(max(version::int), 0)::text FROM public.flyway_schema_history WHERE success),"
        "'failed',(SELECT count(*) FROM public.flyway_schema_history WHERE NOT success))")

    flyway_version = int(identity.get('flyway') or '0')
    flyway_ok = flyway_version >= 43 and identity.get('failed') == 0

    all_rows = dict(**base_rows, **trans_rows)
    tables_summary = {}
    fatal_conflicts = []
    reconcilable_urls = []

    columns = session.query("SELECT json_agg(x) FROM (SELECT table_name,column_name,is_nullable,"
                            "column_default,is_generated,character_maximum_length,data_type "
                            "FROM information_schema.columns WHERE table_schema='public') x")
    colmap = {(c['table_name'], c['column_name']): c for c in columns}
    align_schema_defaults(all_rows, colmap)
    require(all((t, key) in colmap for t, rs in all_rows.items() for r in rs for key in r),
            'Fixture column missing from target schema')

    for table in ALL_TABLES:
        rs = all_rows.get(table, [])
        if not rs:
            continue
        expected = source(table, rs)
        if len(rs) > 500:
            existing_ids = session.query(
                f"SELECT coalesce(json_agg(t.id), '[]'::json) FROM public.{table} t JOIN {expected} e ON t.id=e.id")
        else:
            id_list = ','.join(lit(r['id']) + '::uuid' for r in rs)
            existing_ids = session.query(
                f"SELECT coalesce(json_agg(id), '[]'::json) FROM public.{table} WHERE id IN ({id_list})")
        existing_set = set(existing_ids)

        missing_count = len(rs) - len(existing_set)
        identical_count = 0
        reconcile_count = 0
        conflict_count = 0

        media_col = MEDIA_TABLES.get(table)
        remove = "-'created_at'-'updated_at'" + ("-'password_hash'" if table == 'users' else "-'search_vector'" if table == 'services' else '')

        if existing_set:
            existing_expected = [r for r in rs if r['id'] in existing_set]
            exp_sub = source(table, existing_expected)

            identical = session.query(
                f"SELECT to_json(count(*)) FROM public.{table} t JOIN {exp_sub} e ON t.id=e.id "
                f"WHERE (to_jsonb(t){remove})=(to_jsonb(e){remove})")
            identical_count = identical

            if identical_count < len(existing_set):
                mismatches = session.query(
                    f"SELECT coalesce(json_agg(json_build_object('id', t.id, 'db', to_jsonb(t){remove}, 'expected', to_jsonb(e){remove})), '[]'::json) "
                    f"FROM public.{table} t JOIN {exp_sub} e ON t.id=e.id WHERE (to_jsonb(t){remove})<>(to_jsonb(e){remove})")

                for m in mismatches:
                    rec_id = m['id']
                    db_row = m['db']
                    exp_row = m['expected']

                    diff_keys = [k for k in exp_row if db_row.get(k) != exp_row.get(k)]

                    if media_col and diff_keys == [media_col]:
                        db_val = str(db_row.get(media_col) or '')
                        exp_val = str(exp_row.get(media_col) or '')
                        if LEGACY_CLOUD in db_val and TARGET_CLOUD in exp_val:
                            reconcile_count += 1
                            reconcilable_urls.append(dict(table=table, id=rec_id, column=media_col, old=db_val, new=exp_val))
                            continue

                    conflict_count += 1
                    fatal_conflicts.append(dict(table=table, id=rec_id, differentFields=diff_keys))

        tables_summary[table] = {
            'expected': len(rs),
            'presentInDb': len(existing_set),
            'identical': identical_count,
            'missing': missing_count,
            'reconcilableUrls': reconcile_count,
            'conflicts': conflict_count
        }

    status = 'PREFLIGHT_PASS'
    if not flyway_ok:
        status = 'PREFLIGHT_BLOCKED_FLYWAY_VERSION'
    elif fatal_conflicts:
        status = 'PREFLIGHT_BLOCKED_DATA_CONFLICT'

    return {
        'status': status,
        'identity': identity,
        'flywayCompliant': flyway_ok,
        'flywayRequired': '>= 43',
        'tables': tables_summary,
        'reconcilableUrlsCount': len(reconcilable_urls),
        'reconcilableUrls': reconcilable_urls,
        'conflictsCount': len(fatal_conflicts),
        'fatalConflicts': fatal_conflicts,
        'businessReadiness': {
            'publishedServices': sum(s['status'] == 'PUBLISHED' for s in base_rows['services']),
            'activeOptions': sum(o['status'] == 'ACTIVE' for o in base_rows['service_options']),
            'pendingSafetySamples': sum(d['status'] == 'PENDING' for d in base_rows['service_safety_documents']),
            'approvedSafetyDocuments': sum(d['status'] == 'APPROVED' for d in base_rows['service_safety_documents']),
            'futureSlots': sum(s['date'] > datetime.now(timezone(timedelta(hours=7))).date().isoformat() for s in base_rows['service_slots']),
            'notice': 'SQL preflight is not demo readiness. Compliance approval, PRIVATE units, APIs and Frontend require separate verification.'}
    }



EXTENDED_TABLES = [
    'reviews', 'discount_codes', 'discount_redemptions', 'flash_sales',
    'disputes', 'conversations', 'messages',
    'notifications', 'wishlists', 'recently_vieweds', 'checkin_tokens',
    'vendor_equipment', 'equipment_maintenance', 'sub_order_disruptions',
    'sub_order_reschedule_proposals', 'vendor_fault_compensations',
    'vendor_role_applications'
]

EXTENDED_FIXTURE_FILES = {
    'reviews.json': ['reviews'],
    'discounts.json': ['discount_codes', 'discount_redemptions', 'flash_sales'],
    'disputes.json': ['disputes'],
    'communications.json': ['conversations', 'messages', 'notifications', 'wishlists', 'recently_vieweds'],
    'checkin.json': ['checkin_tokens'],
    'maintenance.json': ['vendor_equipment', 'equipment_maintenance'],
    'disruptions.json': ['sub_order_disruptions', 'sub_order_reschedule_proposals', 'vendor_fault_compensations'],
    'partner_applications.json': ['vendor_role_applications']
}

EXTENDED_TABLE_ORDER = [
    'sub_order_disruptions',
    'sub_order_reschedule_proposals',
    'discount_codes',
    'discount_redemptions',
    'flash_sales',
    'vendor_fault_compensations',
    'reviews',
    'disputes',
    'conversations',
    'messages',
    'notifications',
    'wishlists',
    'recently_vieweds',
    'checkin_tokens',
    'vendor_equipment',
    'equipment_maintenance',
    'vendor_role_applications'
]

TABLE_PK = {
    'vendor_fault_compensations': 'disruption_id',
    'service_operating_schedules': 'service_id',
    'service_operating_schedule_slots': 'slot_id',
}

SCHEDULE_TABLES = (
    'vendor_equipment',
    'service_operating_schedules',
    'service_slots',
    'service_slot_units',
    'service_operating_schedule_slots',
)

EXTRA_CLEANUP_ORDER = [
    'vendor_fault_compensations',
    'discount_redemptions',
    'discount_codes',
    'sub_order_reschedule_proposals',
    'sub_order_disruptions',
    'equipment_maintenance',
    'service_operating_schedule_slots',
    'service_operating_schedules',
    'service_slot_units',
    'vendor_equipment',
    'service_slots',
    'checkin_tokens',
    'recently_vieweds',
    'wishlists',
    'notifications',
    'messages',
    'conversations',
    'disputes',
    'flash_sales',
    'reviews',
    'vendor_role_applications',
]

RESCHEDULE_SERVICE_ID = '88e06f4d-fbb7-5700-a45d-0f6ad1cb0d08'
RESCHEDULE_ORIG_SLOT_ID = 'ed7319d7-6309-5277-bb88-43a2c5c87620'


def pk_col(table):
    return TABLE_PK.get(table, 'id')


def db_now_vn(session):
    raw = session.query("SELECT to_json(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')")
    return datetime.fromisoformat(raw).replace(tzinfo=timezone(timedelta(hours=7)))


def scheduled_slot_id(service_id, day, start):
    key = f'{service_id}|{day}|{start}'
    slot_id = str(uuid.uuid5(SLOT_NAMESPACE, key))
    # The original slot moves with the demo booking while retaining its fixture ID.
    if slot_id == RESCHEDULE_ORIG_SLOT_ID:
        return str(uuid.uuid5(SLOT_NAMESPACE, f'replacement-departure|{key}'))
    return slot_id


def resolve_reschedule_schedule(now_vn):
    demo_today = now_vn.date()
    orig_day = (demo_today + timedelta(days=6)).isoformat()
    deadline_day = (demo_today + timedelta(days=5)).isoformat()
    target_day = (demo_today + timedelta(days=7)).isoformat()
    target_slot_id = scheduled_slot_id(RESCHEDULE_SERVICE_ID, target_day, '07:00:00')
    target_unit_id = str(uuid.uuid5(SLOT_NAMESPACE, f'{target_slot_id}|unit|1'))
    return {
        'today': demo_today,
        'orig_day': orig_day,
        'target_day': target_day,
        'deadline': f'{deadline_day}T19:00:00.000000+07:00',
        'orig_departure': f'{orig_day}T07:00:00.000000+07:00',
        'target_slot_id': target_slot_id,
        'target_unit_id': target_unit_id,
        'disrupt_at': (now_vn - timedelta(minutes=30)).isoformat(),
        'proposal_at': (now_vn - timedelta(minutes=15)).isoformat(),
    }


def rebase_reschedule_fixtures(base_rows, trans_rows, now_vn, fixtures_by_table=None):
    sched = resolve_reschedule_schedule(now_vn)
    for slot in base_rows.get('service_slots', []):
        if slot['id'] == RESCHEDULE_ORIG_SLOT_ID:
            slot['date'] = sched['orig_day']
    for item in trans_rows.get('booking_items', []):
        if item['slot_id'] == RESCHEDULE_ORIG_SLOT_ID:
            item['booking_date'] = sched['orig_day']
    if fixtures_by_table:
        for d in fixtures_by_table.get('sub_order_disruptions', []):
            if d['id'] == 'da010000-0000-0000-0000-000000000001':
                d['original_slot_id'] = RESCHEDULE_ORIG_SLOT_ID
                d['original_departure_at'] = sched['orig_departure']
                d['decision_deadline'] = sched['deadline']
                d['notification_sent_at'] = sched['disrupt_at']
                d['created_at'] = sched['disrupt_at']
                d['updated_at'] = sched['disrupt_at']
        for p in fixtures_by_table.get('sub_order_reschedule_proposals', []):
            if p['id'] == 'fa010000-0000-0000-0000-000000000001':
                p['proposed_slot_id'] = sched['target_slot_id']
                p['expires_at'] = sched['deadline']
                p['notification_sent_at'] = sched['proposal_at']
                p['created_at'] = sched['proposal_at']
                p['updated_at'] = sched['proposal_at']
        for c in fixtures_by_table.get('checkin_tokens', []):
            if c['sub_order_id'] == '00020000-0000-0000-0000-000000000010':
                c['expires_at'] = f"{sched['target_day']}T23:59:59.000000+07:00"
    return sched


def seed_extended_simulation_fixtures(session, base_rows=None, trans_rows=None):
    """Nạp toàn bộ dữ liệu nghiệp vụ mở rộng và đồng bộ 2 chiều (Rule 17)"""
    fixtures_by_table = {}
    for fname, tables in EXTENDED_FIXTURE_FILES.items():
        fpath = TRANS_DIR / fname
        if not fpath.is_file():
            continue
        data = json.loads(fpath.read_text(encoding='utf8'))
        for table in tables:
            if table in data:
                fixtures_by_table[table] = data[table]

    now_vn = db_now_vn(session)
    sched = rebase_reschedule_fixtures(base_rows or {}, trans_rows or {}, now_vn, fixtures_by_table)

    extended_ids = {t: [] for t in EXTENDED_TABLE_ORDER}
    schedule_ids = {t: [] for t in SCHEDULE_TABLES}

    # Ensure deterministic future target slot for reschedule proposals exists before FK check
    if fixtures_by_table.get('sub_order_reschedule_proposals'):
        inserted_target_slots = session.query(f"""
            WITH added AS (
                INSERT INTO public.service_slots (
                    id, service_id, date, start_time, end_time, capacity, booked_count, status, inventory_type, created_at, updated_at
                ) VALUES (
                    {lit(sched['target_slot_id'])}::uuid,
                    {lit(RESCHEDULE_SERVICE_ID)}::uuid,
                    {lit(sched['target_day'])}::date,
                    '07:00:00',
                    '11:30:00',
                    8,
                    0,
                    'OPEN',
                    'SHARED_CAPACITY_UNITS',
                    CURRENT_TIMESTAMP,
                    CURRENT_TIMESTAMP
                ) ON CONFLICT (id) DO NOTHING
                RETURNING id
            ) SELECT coalesce(json_agg(id),'[]'::json) FROM added
        """)
        schedule_ids['service_slots'].extend(inserted_target_slots)

        inserted_target_units = session.query(f"""
            WITH added AS (
                INSERT INTO public.service_slot_units (
                    id, slot_id, unit_number, capacity, booked_count, created_at, updated_at
                ) VALUES (
                    {lit(sched['target_unit_id'])}::uuid,
                    {lit(sched['target_slot_id'])}::uuid,
                    1,
                    8,
                    0,
                    CURRENT_TIMESTAMP,
                    CURRENT_TIMESTAMP
                ) ON CONFLICT (id) DO NOTHING
                RETURNING id
            ) SELECT coalesce(json_agg(id),'[]'::json) FROM added
        """)
        schedule_ids['service_slot_units'].extend(inserted_target_units)

    for table in EXTENDED_TABLE_ORDER:
        rows = fixtures_by_table.get(table, [])
        if not rows:
            continue
        pk = pk_col(table)
        exp = source(table, rows)
        names = list(rows[0].keys())
        targets = ','.join('"' + k + '"' for k in names)
        expressions = ','.join('coalesce(r."' + k + '",CURRENT_TIMESTAMP)' if k in ('created_at', 'updated_at')
                               else 'r."' + k + '"' for k in names)

        if table == 'reviews':
            inserted = session.query(f"""
                WITH added AS (
                    INSERT INTO public.reviews ({targets})
                    SELECT {expressions} FROM {exp} r
                    ON CONFLICT (sub_order_id) DO UPDATE
                    SET rating = EXCLUDED.rating, comment = EXCLUDED.comment,
                        is_visible = EXCLUDED.is_visible, vendor_reply = EXCLUDED.vendor_reply,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE (reviews.rating,reviews.comment,reviews.is_visible,reviews.vendor_reply)
                        IS DISTINCT FROM (EXCLUDED.rating,EXCLUDED.comment,EXCLUDED.is_visible,EXCLUDED.vendor_reply)
                    RETURNING "{pk}"
                ) SELECT coalesce(json_agg("{pk}"),'[]'::json) FROM added
            """)
        elif table == 'checkin_tokens':
            inserted = session.query(f"""
                WITH added AS (
                    INSERT INTO public.checkin_tokens ({targets})
                    SELECT {expressions} FROM {exp} r
                    WHERE NOT EXISTS (
                        SELECT 1 FROM public.checkin_tokens c
                        WHERE c.sub_order_id = r.sub_order_id OR c.qr_token_hash = r.qr_token_hash OR c.id = r.id
                    )
                    RETURNING "{pk}"
                ) SELECT coalesce(json_agg("{pk}"),'[]'::json) FROM added
            """)
        elif table == 'vendor_fault_compensations':
            inserted = session.query(f"""
                WITH added AS (
                    INSERT INTO public.vendor_fault_compensations ({targets})
                    SELECT {expressions} FROM {exp} r
                    WHERE NOT EXISTS (
                        SELECT 1 FROM public.vendor_fault_compensations c
                        WHERE c.disruption_id = r.disruption_id OR c.voucher_id = r.voucher_id
                    )
                    RETURNING "{pk}"
                ) SELECT coalesce(json_agg("{pk}"),'[]'::json) FROM added
            """)
        elif table == 'sub_order_disruptions':
            inserted = session.query(f"""
                WITH added AS (
                    INSERT INTO public.sub_order_disruptions ({targets})
                    SELECT {expressions} FROM {exp} r
                    ON CONFLICT (sub_order_id, source_key) DO NOTHING
                    RETURNING "{pk}"
                ) SELECT coalesce(json_agg("{pk}"),'[]'::json) FROM added
            """)
        else:
            inserted = session.query(f"""
                WITH added AS (
                    INSERT INTO public.{table} ({targets})
                    SELECT {expressions} FROM {exp} r
                    ON CONFLICT (id) DO NOTHING
                    RETURNING "{pk}"
                ) SELECT coalesce(json_agg("{pk}"),'[]'::json) FROM added
            """)
        extended_ids[table].extend(inserted)

    # Two-Way Synchronization (Rule 17):
    # Synchronize review metrics, vendor badge tiers, conversations, and discount counts strictly within demo scope
    if base_rows and base_rows.get('services'):
        srv_exp = source('services', base_rows['services'])
        session.send(f"""
            -- 1. Sync service ratings only for demo services
            UPDATE public.services s
            SET avg_rating = COALESCE(sub.avg_r, 0.00),
                rating_count = COALESCE(sub.cnt_r, 0)
            FROM {srv_exp} ds
            LEFT JOIN (
                SELECT service_id,
                       ROUND(AVG(rating)::numeric, 2) AS avg_r,
                       COUNT(*)::int AS cnt_r
                FROM public.reviews
                WHERE is_visible = true
                GROUP BY service_id
            ) sub ON sub.service_id = ds.id
            WHERE s.id = ds.id;
        """)

    if base_rows and base_rows.get('vendors'):
        vnd_exp = source('vendors', base_rows['vendors'])
        session.send(f"""
            -- 2. Sync vendor ratings and badge tiers only for demo vendors
            UPDATE public.vendors v
            SET rating_avg = COALESCE(sub.avg_r, 0.00),
                rating_count = COALESCE(sub.cnt_r, 0),
                badge_tier = CASE
                    WHEN COALESCE(sub.cnt_r, 0) >= 5 AND COALESCE(sub.avg_r, 0) >= 4.5 THEN 'TOP_RATED'
                    WHEN COALESCE(sub.cnt_r, 0) >= 1 AND COALESCE(sub.avg_r, 0) >= 3.5 THEN 'VERIFIED'
                    ELSE 'NONE'
                END
            FROM {vnd_exp} dv
            LEFT JOIN (
                SELECT vendor_id,
                       ROUND(AVG(rating)::numeric, 2) AS avg_r,
                       COUNT(*)::int AS cnt_r
                FROM public.reviews
                WHERE is_visible = true
                GROUP BY vendor_id
            ) sub ON sub.vendor_id = dv.id
            WHERE v.id = dv.id;
        """)

    if fixtures_by_table.get('conversations'):
        conv_exp = source('conversations', fixtures_by_table['conversations'])
        session.send(f"""
            -- 3. Sync conversation last_message_sequence only for demo conversations
            UPDATE public.conversations c
            SET last_message_sequence = sub.max_seq
            FROM {conv_exp} dc
            JOIN (
                SELECT conversation_id, MAX(message_sequence) AS max_seq
                FROM public.messages
                GROUP BY conversation_id
            ) sub ON sub.conversation_id = dc.id
            WHERE c.id = dc.id;
        """)

    demo_codes = fixtures_by_table.get('discount_codes', [])
    if demo_codes:
        dc_exp = source('discount_codes', demo_codes)
        session.send(f"""
            -- 4. Sync discount_codes used_count and spent_budget only for demo codes (including zero-redemption codes)
            UPDATE public.discount_codes d
            SET used_count = COALESCE(sub.cnt_red, 0),
                spent_budget = COALESCE(sub.sum_deducted, 0)
            FROM {dc_exp} dc
            LEFT JOIN (
                SELECT discount_code_id,
                       COUNT(*)::int AS cnt_red,
                       COALESCE(SUM(amount_deducted), 0) AS sum_deducted
                FROM public.discount_redemptions
                GROUP BY discount_code_id
            ) sub ON sub.discount_code_id = dc.id
            WHERE d.id = dc.id;
        """)

    demo_redemptions = fixtures_by_table.get('discount_redemptions', [])
    if demo_redemptions:
        red_exp = source('discount_redemptions', demo_redemptions)
        session.send(f"""
            -- 5. Sync master_orders discount fields from redemptions only for demo master orders
            UPDATE public.master_orders m
            SET discount_code_id = r.discount_code_id,
                discount_amount = r.amount_deducted
            FROM public.discount_redemptions r
            JOIN {red_exp} dr ON dr.id = r.id
            WHERE m.id = r.master_order_id AND m.id = dr.master_order_id;
        """)

    review_parents = verify_extended_business_integrity(session, fixtures_by_table)
    return extended_ids, schedule_ids, review_parents


def verify_extended_business_integrity(session, fixtures_by_table=None):
    """Xác minh toàn vẹn quan hệ nghiệp vụ mở rộng trước khi commit."""
    # 0. Kiểm tra sự hiện diện đầy đủ của các bản ghi mở rộng đã nạp (chống xóa rỗng bảng như reviews)
    if fixtures_by_table:
        for table in EXTENDED_TABLE_ORDER:
            rows = fixtures_by_table.get(table, [])
            if not rows:
                continue
            pk = pk_col(table)
            exp = source(table, rows)
            missing = session.query(f"""
                SELECT to_json(count(*))
                FROM {exp} e
                LEFT JOIN public.{table} t ON t."{pk}" = e."{pk}"
                WHERE t."{pk}" IS NULL
            """)
            require(missing == 0, f"Integrity check failed: {missing} expected rows missing from {table}")

    # Showcase records live only in the package archive, never in the transaction table.
    review_parents = session.query("""
        WITH review_links AS (
            SELECT r.id,r.sub_order_id,s.id IS NULL AS orphan,
                   m.id IS NOT NULL AND s.status IS NOT DISTINCT FROM 'COMPLETED'
                       AND (r.customer_id,r.service_id,r.vendor_id)
                           IS NOT DISTINCT FROM (m.customer_id,s.service_id,s.vendor_id) AS valid
            FROM public.reviews r
            LEFT JOIN public.sub_orders s ON s.id = r.sub_order_id
            LEFT JOIN public.master_orders m ON m.id = s.master_order_id
        )
        SELECT json_build_object('total',count(*),
            'validParent',count(*) FILTER (WHERE valid),
            'orphan',count(*) FILTER (WHERE orphan),
            'invalidParent',count(*) FILTER (WHERE NOT orphan AND NOT valid))
        FROM review_links
    """)
    require(review_parents['invalidParent'] == 0,
            f"Integrity check failed: {review_parents['invalidParent']} reviews with invalid order relationships")
    require(review_parents['orphan'] == 0, 'Orphan transactional review')
    review_parents['archivedShowcase'] = len(json.loads(
        (TRANS_DIR / 'reviews.json').read_text(encoding='utf8'))['showcase_reviews'])
    review_parents['unexpectedOrphan'] = review_parents['orphan']

    # 2. Quan hệ Khiếu nại - Hoàn tiền & Trạng thái hoàn tiền theo RefundProcessingService
    invalid_dispute_orders = session.query("""
        SELECT to_json(count(*))
        FROM public.disputes d
        LEFT JOIN public.sub_orders s ON s.id = d.sub_order_id
        LEFT JOIN public.master_orders m ON m.id = s.master_order_id
        WHERE m.id IS NULL
           OR d.order_id IS DISTINCT FROM m.id
           OR d.customer_id IS DISTINCT FROM m.customer_id
    """)
    require(invalid_dispute_orders == 0,
            f"Integrity check failed: {invalid_dispute_orders} disputes with the wrong order or customer")

    missing_refunds = session.query("""
        SELECT to_json(count(*))
        FROM public.disputes d
        JOIN public.sub_orders s ON s.id = d.sub_order_id
        WHERE d.status IN ('RESOLVED_REFUND', 'RESOLVED_PARTIAL')
          AND NOT EXISTS (
              SELECT 1 FROM public.refunds r
              WHERE r.sub_order_id = d.sub_order_id
                AND r.status IN ('PENDING', 'PROCESSED')
                AND r.refund_percentage = d.refund_percentage
                AND r.amount = ROUND(s.final_amount * d.refund_percentage / 100.0, 2)
                AND r.requested_by = d.resolved_by
                AND r.created_at >= d.resolved_at
                AND (r.status = 'PENDING' OR r.processed_at >= r.created_at)
          )
    """)
    require(missing_refunds == 0, f"Integrity check failed: {missing_refunds} resolved disputes missing valid/timely refund")

    invalid_refund_states = session.query("""
        WITH processed AS (
            SELECT sub_order_id, payment_id, amount, provider, created_at, processed_at
            FROM public.refunds
            WHERE status = 'PROCESSED' AND sub_order_id IS NOT NULL
        ), by_item AS (
            SELECT sub_order_id, SUM(amount) AS total FROM processed GROUP BY sub_order_id
        ), by_payment AS (
            SELECT payment_id, SUM(amount) AS total FROM processed GROUP BY payment_id
        )
        SELECT to_json(count(*))
        FROM (
            SELECT r.sub_order_id
            FROM processed r
            LEFT JOIN public.sub_orders s ON s.id = r.sub_order_id
            LEFT JOIN public.payments p ON p.id = r.payment_id
            WHERE s.id IS NULL OR p.id IS NULL
               OR p.master_order_id IS DISTINCT FROM s.master_order_id
               OR p.provider IS DISTINCT FROM r.provider
               OR r.processed_at IS NULL OR r.processed_at < r.created_at
            UNION ALL
            SELECT s.id FROM by_item r JOIN public.sub_orders s ON s.id = r.sub_order_id
            WHERE r.total > s.final_amount
               OR s.status IS DISTINCT FROM
                    CASE WHEN r.total = s.final_amount THEN 'REFUNDED' ELSE 'PARTIALLY_REFUNDED' END
            UNION ALL
            SELECT p.id
            FROM by_payment r
            JOIN public.payments p ON p.id = r.payment_id
            JOIN public.master_orders m ON m.id = p.master_order_id
            WHERE r.total > p.amount
               OR p.status IS DISTINCT FROM CASE WHEN r.total = p.amount THEN 'REFUNDED' ELSE 'SUCCESS' END
               OR m.payment_status IS DISTINCT FROM CASE WHEN r.total = p.amount THEN 'REFUNDED' ELSE 'PAID' END
            UNION ALL
            SELECT m.id
            FROM public.master_orders m
            JOIN public.bookings b ON b.id = m.booking_id
            WHERE EXISTS (
                SELECT 1 FROM public.sub_orders s JOIN by_item r ON r.sub_order_id = s.id
                WHERE s.master_order_id = m.id
            )
            AND NOT EXISTS (
                SELECT 1 FROM public.sub_orders s WHERE s.master_order_id = m.id
                  AND s.status NOT IN ('REFUNDED', 'CANCELLED', 'REJECTED')
            )
            AND (m.status IS DISTINCT FROM 'CANCELLED' OR b.status IS DISTINCT FROM 'CANCELLED')
        ) bad
    """)
    require(invalid_refund_states == 0, f"Integrity check failed: {invalid_refund_states} invalid refund state transitions")

    # 3. Quan hệ Đề xuất đổi ca - Đúng vendor, cùng dịch vụ, slot tương lai & chưa hết hạn
    invalid_proposals = session.query("""
        SELECT to_json(count(*))
        FROM public.sub_order_reschedule_proposals p
        JOIN public.sub_orders s ON s.id = p.sub_order_id
        JOIN public.service_slots sl ON sl.id = p.proposed_slot_id
        WHERE sl.service_id <> s.service_id
           OR p.vendor_id <> s.vendor_id
           OR s.status IN ('COMPLETED', 'CANCELLED', 'REJECTED')
           OR (p.status = 'PENDING' AND (
               sl.status <> 'OPEN'
               OR p.expires_at <= p.created_at
               OR p.expires_at <= CURRENT_TIMESTAMP
               OR (sl.date + sl.start_time) AT TIME ZONE 'Asia/Ho_Chi_Minh' <= p.created_at
               OR (sl.date + sl.start_time) AT TIME ZONE 'Asia/Ho_Chi_Minh' <= CURRENT_TIMESTAMP
           ))
    """)
    require(invalid_proposals == 0, f"Integrity check failed: {invalid_proposals} reschedule proposals invalid (wrong vendor/service, expired, terminal order, or non-future slot)")

    # 4. Quan hệ Gián đoạn - Trạng thái đơn, thời hạn xử lý & khởi hành slot gốc
    invalid_disruptions = session.query("""
        SELECT to_json(count(*))
        FROM public.sub_order_disruptions d
        JOIN public.service_slots s ON s.id = d.original_slot_id
        JOIN public.sub_orders so ON so.id = d.sub_order_id
        WHERE d.original_departure_at <> (s.date + s.start_time) AT TIME ZONE 'Asia/Ho_Chi_Minh'
           OR (d.status = 'AWAITING_DECISION' AND (
               so.status IN ('COMPLETED', 'CANCELLED', 'REJECTED')
               OR d.decision_deadline <= CURRENT_TIMESTAMP
               OR d.original_departure_at <= CURRENT_TIMESTAMP
           ))
    """)
    require(invalid_disruptions == 0, f"Integrity check failed: {invalid_disruptions} disruptions with invalid order status, expired deadline, or departure time mismatch")

    # 5. Quan hệ Bồi thường Vendor - Gián đoạn VENDOR_FAULT & đúng công thức paid_basis/rate_bps/voucher
    invalid_compensations = session.query("""
        SELECT to_json(count(*))
        FROM public.vendor_fault_compensations c
        JOIN public.sub_order_disruptions d ON d.id = c.disruption_id
        JOIN public.sub_orders s ON s.id = c.sub_order_id
        JOIN public.master_orders m ON m.id = s.master_order_id
        JOIN public.discount_codes v ON v.id = c.voucher_id
        WHERE d.reason <> 'VENDOR_FAULT'
           OR c.sub_order_id <> d.sub_order_id
           OR c.original_slot_id <> d.original_slot_id
           OR c.vendor_id <> s.vendor_id
           OR c.paid_basis <> s.final_amount
           OR c.rate_bps <= 0
           OR c.amount <> FLOOR((c.paid_basis * c.rate_bps) / 10000.0)
           OR c.remaining_amount < 0
           OR c.remaining_amount > c.amount
           OR v.compensation_disruption_id <> c.disruption_id
           OR v.recipient_customer_id <> m.customer_id
           OR v.discount_value <> c.amount
           OR v.max_discount_amount <> c.amount
    """)
    require(invalid_compensations == 0, f"Integrity check failed: {invalid_compensations} vendor fault compensations invalid or misaligned with order/voucher")

    # 6. Quan hệ Mã giảm giá, lượt dùng, hạn mức theo khách & đồng bộ used_count
    invalid_vendor_vouchers = session.query("""
        SELECT to_json(count(*))
        FROM public.master_orders m
        JOIN public.discount_codes d ON d.id = m.discount_code_id
        JOIN public.sub_orders s ON s.master_order_id = m.id
        WHERE d.scope = 'VENDOR' AND d.vendor_id <> s.vendor_id
    """)
    require(invalid_vendor_vouchers == 0, f"Integrity check failed: {invalid_vendor_vouchers} vendor vouchers applied to orders of other vendors")

    invalid_redemptions = session.query("""
        SELECT to_json(count(*))
        FROM public.discount_redemptions r
        JOIN public.master_orders m ON m.id = r.master_order_id
        JOIN public.discount_codes d ON d.id = r.discount_code_id
        WHERE r.customer_id <> m.customer_id
           OR m.discount_code_id IS DISTINCT FROM r.discount_code_id
           OR m.discount_amount IS DISTINCT FROM r.amount_deducted
           OR (d.scope = 'VENDOR' AND NOT EXISTS (
               SELECT 1 FROM public.sub_orders s
               WHERE s.master_order_id = m.id AND s.vendor_id = d.vendor_id
           ))
    """)
    require(invalid_redemptions == 0, f"Integrity check failed: {invalid_redemptions} discount_redemptions mismatched with order customer/voucher/amount")

    invalid_voucher_counts = session.query("""
        SELECT to_json(count(*))
        FROM public.discount_codes d
        LEFT JOIN (
            SELECT discount_code_id, COUNT(*)::int AS actual_cnt
            FROM public.discount_redemptions
            GROUP BY discount_code_id
        ) rc ON rc.discount_code_id = d.id
        WHERE d.used_count <> COALESCE(rc.actual_cnt, 0)
           OR (d.max_uses IS NOT NULL AND d.used_count > d.max_uses)
    """)
    require(invalid_voucher_counts == 0, f"Integrity check failed: {invalid_voucher_counts} discount_codes with out-of-sync used_count or exceeding max_uses")

    per_user_overage = session.query("""
        SELECT to_json(count(*))
        FROM (
            SELECT d.id, r.customer_id
            FROM public.discount_codes d
            JOIN public.discount_redemptions r ON r.discount_code_id = d.id
            WHERE d.max_uses_per_user IS NOT NULL
            GROUP BY d.id, r.customer_id, d.max_uses_per_user
            HAVING COUNT(*) > d.max_uses_per_user
        ) overages
    """)
    require(per_user_overage == 0, f"Integrity check failed: {per_user_overage} (voucher, customer) pairs exceed max_uses_per_user")

    # 7. Quan hệ Hội thoại & Tin nhắn: đúng customer, đúng vendor thuộc sub_orders của đơn hàng
    invalid_conversations = session.query("""
        SELECT to_json(count(*))
        FROM public.conversations c
        LEFT JOIN public.master_orders m ON m.id = c.master_order_id
        WHERE (c.master_order_id IS NOT NULL AND (
                  c.customer_id <> m.customer_id
               OR NOT EXISTS (
                   SELECT 1 FROM public.sub_orders s
                   WHERE s.master_order_id = m.id AND s.vendor_id = c.vendor_id
               )
              ))
    """)
    require(invalid_conversations == 0, f"Integrity check failed: {invalid_conversations} conversations with mismatched customer or vendor")

    invalid_messages = session.query("""
        SELECT to_json(count(*))
        FROM public.messages msg
        JOIN public.conversations c ON c.id = msg.conversation_id
        JOIN public.vendors v ON v.id = c.vendor_id
        WHERE msg.sender_id NOT IN (c.customer_id, v.user_id)
    """)
    require(invalid_messages == 0, f"Integrity check failed: {invalid_messages} messages sent by non-participant users")

    # 8. Đồng bộ số tiền giảm giá, thanh toán canonical và cơ sở tính hoa hồng
    mismatched_financials = session.query("""
        SELECT to_json(count(*))
        FROM public.master_orders m
        JOIN (
            SELECT master_order_id,
                   SUM(discount_amount) AS total_sub_disc,
                   SUM(final_amount) AS total_sub_final
            FROM public.sub_orders
            GROUP BY master_order_id
        ) s ON s.master_order_id = m.id
        JOIN public.payments p ON p.master_order_id = m.id
        WHERE m.discount_amount <> s.total_sub_disc
           OR m.total_amount <> s.total_sub_final
           OR p.amount <> m.total_amount
           OR (p.status IN ('SUCCESS','REFUNDED') AND p.paid_at IS NOT NULL AND NOT EXISTS (
               SELECT 1 FROM public.payments pc
               WHERE pc.master_order_id = m.id AND pc.id = p.id AND pc.is_canonical = true
           ))
    """)
    require(mismatched_financials == 0, f"Integrity check failed: {mismatched_financials} orders with mismatched discount, payment, or missing canonical payment")

    mismatched_basis = session.query("""
        SELECT to_json(count(*))
        FROM public.sub_orders s
        WHERE s.commission_basis_amount <> (s.subtotal_amount - COALESCE(s.vendor_discount_amount, 0))
    """)
    require(mismatched_basis == 0, f"Integrity check failed: {mismatched_basis} sub_orders with incorrect commission_basis_amount")

    # 9. Payout requests: trạng thái đã xử lý phải có processed_at >= created_at
    invalid_payouts = session.query("""
        SELECT to_json(count(*))
        FROM public.payout_requests pr
        LEFT JOIN public.users u ON u.id = pr.processed_by
        WHERE (pr.status IN ('APPROVED', 'PAID', 'REJECTED') AND (
                  u.role IS DISTINCT FROM 'ADMIN' OR pr.processed_at IS NULL OR pr.processed_at < pr.created_at
              ))
           OR (pr.status = 'REQUESTED' AND (pr.processed_by IS NOT NULL OR pr.processed_at IS NOT NULL))
    """)
    require(invalid_payouts == 0, f"Integrity check failed: {invalid_payouts} payout_requests with invalid processed_at/processed_by state")
    return review_parents


def execute_sync(session, base_rows, trans_rows, audit, demo_password=None):
    require(audit['flywayCompliant'], 'Cannot sync demo data: target database Flyway version is below 43')
    require(audit['conflictsCount'] == 0, 'Cannot sync demo data: unrelated field conflicts detected in database')

    rebase_reschedule_fixtures(base_rows, trans_rows, db_now_vn(session))
    all_rows = dict(**base_rows, **trans_rows)

    session.send('LOCK TABLE ' + ','.join('public.' + t for t in ALL_TABLES) + ' IN SHARE ROW EXCLUSIVE MODE')

    reconciled_count = 0
    for rec in audit['reconcilableUrls']:
        tbl = rec['table']
        col = rec['column']
        rec_id = rec['id']
        new_url = rec['new']
        session.send(f"UPDATE public.{tbl} SET \"{col}\" = {lit(new_url)}, updated_at = CURRENT_TIMESTAMP WHERE id = {lit(rec_id)}::uuid")
        reconciled_count += 1

    require(demo_password is not None, 'Explicit runtime demo credentials required')
    import bcrypt
    for u in base_rows['users']:
        u['password_hash'] = bcrypt.hashpw(demo_password.encode('utf8'), bcrypt.gensalt(rounds=10, prefix=b'2a')).decode()

    columns = session.query("SELECT json_agg(x) FROM (SELECT table_name,column_name,is_nullable,"
                            "column_default,is_generated,character_maximum_length,data_type "
                            "FROM information_schema.columns WHERE table_schema='public') x")
    colmap = {(c['table_name'], c['column_name']): c for c in columns}
    align_schema_defaults(all_rows, colmap)

    inserted_results = {}
    inserted_ids = {}
    for table in ALL_TABLES:
        rs = all_rows[table]
        exp = source(table, rs)
        names = list(rs[0])
        targets = ','.join('"' + k + '"' for k in names)
        expressions = ','.join('coalesce(r."' + k + '",CURRENT_TIMESTAMP)' if k in ('created_at', 'updated_at')
                               else 'r."' + k + '"' for k in names)

        where_cond = f"WHERE NOT EXISTS(SELECT 1 FROM public.{table} t WHERE t.id=r.id"
        if table == 'service_slots':
            where_cond += " OR (t.service_id=r.service_id AND t.date=r.date AND t.start_time=r.start_time)"
        elif table == 'service_slot_units':
            where_cond += " OR (t.slot_id=r.slot_id AND t.unit_number=r.unit_number)"
        elif table == 'settlements':
            where_cond += " OR (t.vendor_id=r.vendor_id AND t.period_start=r.period_start AND t.period_end=r.period_end)"
        where_cond += ")"

        inserted = session.query(
            f"WITH added AS (INSERT INTO public.{table} ({targets}) "
            f"SELECT {expressions} FROM {exp} r "
            f"{where_cond} RETURNING id) "
            f"SELECT coalesce(json_agg(id),'[]'::json) FROM added")

        inserted_results[table] = len(inserted)
        inserted_ids[table] = inserted

    # Align slot & unit booked_count and inventory_type on existing slots/units
    session.send(
        f"UPDATE public.service_slots s "
        f"SET booked_count = r.booked_count, inventory_type = r.inventory_type "
        f"FROM {source('service_slots', base_rows['service_slots'])} r "
        f"WHERE s.id = r.id AND (s.booked_count <> r.booked_count OR s.inventory_type <> r.inventory_type)"
    )
    session.send(
        f"UPDATE public.service_slot_units u "
        f"SET booked_count = r.booked_count "
        f"FROM {source('service_slot_units', base_rows['service_slot_units'])} r "
        f"WHERE u.id = r.id AND u.booked_count <> r.booked_count"
    )

    provisioned = 0
    for u in base_rows['users']:
        provisioned += session.query(
            f"WITH changed AS (UPDATE public.users SET password_hash={lit(u['password_hash'])} "
            f"WHERE id={lit(u['id'])}::uuid AND email={lit(u['email'])} AND role={lit(u['role'])} "
            "AND password_hash IS NULL RETURNING id) SELECT to_json(count(*)) FROM changed")

    for table in ALL_TABLES:
        rs = all_rows[table]
        if len(rs) > 500:
            cnt = session.query(f"SELECT to_json(count(*)) FROM public.{table} t JOIN {source(table, rs)} e ON t.id=e.id")
        else:
            id_list = ','.join(lit(r['id']) + '::uuid' for r in rs)
            cnt = session.query(f"SELECT to_json(count(*)) FROM public.{table} WHERE id IN ({id_list})")
        require(cnt == len(rs), f"Post-sync fixture count incomplete for table: {table}")

    extended_ids, schedule_ids, review_parents = seed_extended_simulation_fixtures(session, base_rows, trans_rows)

    return {
        'status': 'SYNC_SUCCESS',
        'urlsReconciled': reconciled_count,
        'insertedByTable': inserted_results,
        'insertedIds': inserted_ids,
        'extendedIds': extended_ids,
        'reviewParents': review_parents,
        'applyReadiness': 'BLOCKED' if review_parents['unexpectedOrphan'] else 'READY',
        'scheduleIds': schedule_ids,
        'existingNullCredentialsProvisioned': provisioned,
        'totalInserted': sum(inserted_results.values()),
        'totalVerifiedInDb': sum(len(rs) for rs in all_rows.values())
    }


# V81 changes only the settlement exclusion CHECK, the V80 table/FK/trigger inventory is identical.
REPLACEMENT_FLYWAY_VERSION = 80
RESET_INVENTORY_SQL = """
SELECT json_build_object(
 'schemas',(SELECT json_agg(nspname ORDER BY nspname) FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'),
 'tables',(SELECT json_agg(x ORDER BY x.name) FROM (
   SELECT n.nspname||'.'||c.relname name,c.relkind kind,
     (SELECT json_agg(json_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attgenerated) ORDER BY a.attnum)
      FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) columns
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND c.relkind IN ('r','p','f','v','m')) x),
 'foreignKeys',(SELECT coalesce(json_agg(x ORDER BY x.child,x.name),'[]'::json) FROM (
   SELECT c.conname name,cn.nspname||'.'||ch.relname child,pn.nspname||'.'||pa.relname parent,
     (SELECT json_agg(a.attname ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(num,ord)
      JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num) childColumns,
     (SELECT json_agg(a.attname ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(num,ord)
      JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num) parentColumns,
     pg_get_constraintdef(c.oid) definition,c.convalidated validated
   FROM pg_constraint c JOIN pg_class ch ON ch.oid=c.conrelid JOIN pg_namespace cn ON cn.oid=ch.relnamespace
   JOIN pg_class pa ON pa.oid=c.confrelid JOIN pg_namespace pn ON pn.oid=pa.relnamespace
   WHERE c.contype='f' AND (cn.nspname !~ '^pg_' OR pn.nspname !~ '^pg_')) x),
 'triggers',(SELECT coalesce(json_agg(x ORDER BY x.table_name,x.name),'[]'::json) FROM (
   SELECT n.nspname||'.'||c.relname table_name,t.tgname name,t.tgenabled enabled,
     pg_get_triggerdef(t.oid) definition,
     md5(replace(pg_get_functiondef(t.tgfoid),chr(13)||chr(10),chr(10))) function_md5
   FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE NOT t.tgisinternal AND n.nspname !~ '^pg_') x))
"""

PROTECTED_TABLES = (
    'flyway_schema_history', 'system_configs', 'category_safety_rules', 'vendor_commission_policies',
    'exchange_rates', 'commission_rules', 'ai_knowledge_corpus_syncs', 'ai_knowledge_documents',
    'ai_knowledge_sections',
)
# These source-defined relationships predate explicit FK constraints.
PROTECTED_LEGACY_REFERENCES = (
    ('system_configs', 'updated_by', 'users'),
    ('commission_rules', 'updated_by', 'users'),
    ('categories', 'parent_id', 'categories'),
    ('services', 'vendor_id', 'vendors'),
    ('vendors', 'user_id', 'users'),
    ('vendors', 'verified_by', 'users'),
)


def replacement_inventory(session):
    reviewed = json.loads((ROOT / 'expected_database_schema.json').read_text(encoding='utf8'))
    versions = session.query("SELECT json_agg(version) FROM flyway_schema_history WHERE success AND version IS NOT NULL")
    tables_by_name = {table['name']: table for table in reviewed['schema']['tables']}
    if '83' not in versions:
        preferences = tables_by_name['public.ai_customer_preferences']
        preferences['columns'] = [col for col in preferences['columns'] if col[0] != 'onboarding_pending']
    if '84' not in versions:
        slots = tables_by_name['public.service_slots']
        slots['columns'] = [col for col in slots['columns'] if col[0] != 'weather_cancelled']
    if '85' not in versions:
        title = next(col for col in tables_by_name['public.notifications']['columns'] if col[0] == 'title')
        title[1] = 'character varying(255)'
    actual = session.query(RESET_INVENTORY_SQL)
    require(actual == reviewed['schema'], 'Unreviewed schema/table/column/foreign-key/trigger inventory; replacement blocked')
    tables = reviewed['classification']
    require(set(tables) == {t['name'].removeprefix('public.') for t in actual['tables']} and
            all(v == ('preserve' if t in PROTECTED_TABLES else 'replace') for t, v in tables.items()),
            'Incomplete reviewed replacement inventory')
    # All table names come from this checked package, never from an operator argument.
    require(all(re.fullmatch('[a-z_]+', t) for t in tables), 'Unsafe reviewed table inventory')
    session.send('LOCK TABLE ' + ','.join('public.' + t for t in sorted(tables)) + ' IN ACCESS EXCLUSIVE MODE')
    # Recheck after locks; concurrent schema changes cannot silently broaden scope.
    require(session.query(RESET_INVENTORY_SQL) == actual, 'Schema inventory changed while acquiring locks')
    return reviewed


def protected_snapshot(session, tables):
    result = {}
    for table in tables:
        condition = '' if table in PROTECTED_TABLES else f" WHERE EXISTS(SELECT 1 FROM pg_temp.demo_reset_keep k WHERE k.table_name={lit(table)} AND k.id=t.id)"
        rows = session.query(f"SELECT coalesce(json_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::json) FROM public.{table} t" + condition)
        result[table] = {'count': len(rows), 'sha256': hashlib.sha256(json.dumps(rows, sort_keys=True, separators=(',', ':')).encode()).hexdigest()}
    return result


def protected_references(reviewed):
    # The keep set tracks UUID id rows. Keyed operational records such as
    # slot cancellation and compensation recovery are deleted using the full
    # reviewed FK graph, but cannot be roots of protected references.
    id_tables = {table['name'].removeprefix('public.') for table in reviewed['schema']['tables']
                 if any(column[:3] == ['id', 'uuid', True] for column in table['columns'])}
    require(set(PROTECTED_TABLES) - {'flyway_schema_history'} <= id_tables,
            'Unsupported reviewed key on a protected table')
    refs = []
    for fk in reviewed['schema']['foreignKeys']:
        child = fk['child'].removeprefix('public.')
        parent = fk['parent'].removeprefix('public.')
        if child not in id_tables:
            continue
        require(parent in id_tables and len(fk['childcolumns']) == 1 and fk['parentcolumns'] == ['id'],
                'Unsupported reviewed foreign key on a UUID-id table')
        refs.append((child, fk['childcolumns'][0], parent))
    return refs + list(PROTECTED_LEGACY_REFERENCES)


# Equipment compatibility controls substitution during maintenance. Bind the
# reviewed generator to service IDs, never to text matches or unit capacity.
EQUIPMENT_BY_SERVICE = {
    '088d874c-a61e-5b58-a7a9-497f32a56901': ('Mô tô nước – Danabeach', 'JET_SKI'),
    '160e67fc-f236-5871-9971-5555cf855d02': ('Ván SUP – Surf Shack', 'SUP'),
    '2cdfabcf-13a2-550a-8f9e-283aad7053c9': ('Mô tô nước – Kajin Vina', 'JET_SKI'),
    '3758c297-54ff-5887-89bd-62220227570b': ('Bộ dù bay kéo – Danabeach', 'PARASAIL'),
    '4190046d-112a-5b93-beb2-bcc8b1cd16d4': ('Bộ dù bay kéo – Kajin Vina', 'PARASAIL'),
    '4b79c4cd-a138-59ca-83c3-d396c1208ac4': ('Ván lướt sóng – Surf Shack', 'SURFBOARD'),
    '508d4dad-4227-527b-9df3-8416dd870c04': ('Ván lướt sóng – DNOA', 'SURFBOARD'),
    '57c22a43-22fd-57da-894c-257ade02450d': ('Bộ dụng cụ lặn ống thở theo nhóm – Loca Travel', 'DIVING'),
    '83ee83c5-c08b-5f6e-924e-db3ceaacd364': ('Phao chuối kéo – Danabeach', 'TOWABLE_SPORTS'),
    '88e06f4d-fbb7-5700-a45d-0f6ad1cb0d08': ('Ca nô câu cá – D2Tour', 'BOAT_CRUISE'),
    'bf8626cd-2271-59ab-9273-4fdd10eb451e': ('Thuyền kayak – DNOA', 'KAYAK'),
    'c4c56ae2-5f9b-555c-81f1-f0d4c8dd7c1b': ('Bộ dù bay kéo – DNOA', 'PARASAIL'),
    'fd6fced2-812e-56ce-817f-80bb3d0841e9': ('Phao chuối kéo – Kajin Vina', 'TOWABLE_SPORTS'),
}


def equipment_description(service_id, number):
    require(service_id in EQUIPMENT_BY_SERVICE, 'Unknown equipment service')
    label, group = EQUIPMENT_BY_SERVICE[service_id]
    return f'{label} #{number:02d}', group


def seed_demo_operating_schedule(session, base_rows):
    # Derive synthetic departures only for reviewed, published demo services.
    # Keep all canonical slots (including historical booking anchors) untouched.
    now = db_now_vn(session).replace(tzinfo=None)
    sched_info = resolve_reschedule_schedule(db_now_vn(session))
    today = now.date()
    horizon_days = DEMO_HORIZON_DAYS
    days = ('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY')
    templates = {slot['service_id']: slot for slot in base_rows['service_slots']}
    private_capacity = {}
    published = {service['id'] for service in base_rows['services'] if service['status'] == 'PUBLISHED'}
    for option in base_rows['service_options']:
        service_id = option['service_id']
        if service_id in published and option['status'] == 'ACTIVE' and option['option_type'] == 'PRIVATE':
            capacity = option['max_pax_per_package']
            require(isinstance(capacity, int) and capacity > 0, 'Published demo private option needs a capacity')
            private_capacity[service_id] = max(private_capacity.get(service_id, 0), capacity)

    schedules, slots, equipment, units = [], [], [], []
    existing_slot_ids = {s['id'] for s in base_rows['service_slots']}
    existing_departures = {(s['service_id'], s['date'], time.fromisoformat(s['start_time']))
                           for s in base_rows['service_slots']}
    existing_departures.add((RESCHEDULE_SERVICE_ID, sched_info['target_day'], time(7, 0)))
    for service in base_rows['services']:
        service_id = service['id']
        if service_id not in published:
            continue
        template = templates[service_id]
        times = _schedule_for(service, template)
        require(all(time.fromisoformat(start) < time.fromisoformat(end) for start, end in times)
                and all(time.fromisoformat(first[1]) <= time.fromisoformat(second[0])
                        for first, second in zip(times, times[1:])), 'Invalid demo departure template')

        # Named demo assets keep each service's reviewed unit count and size.
        snorkel_demo = service_id == '57c22a43-22fd-57da-894c-257ade02450d'
        unit_count, unit_capacity = (2, template['capacity'] // 2) if snorkel_demo else PRIVATE_SERVICE_CONFIG.get(service_id, (0, 0))
        require(private_capacity.get(service_id, 0) <= unit_capacity, 'Demo equipment does not fit private option')
        equipment_rule = []
        for number in range(1, unit_count + 1):
            equipment_id = str(uuid.uuid5(uuid.UUID(service_id), f'demo-equipment:{number}'))
            label, group = equipment_description(service_id, number)
            equipment.append({'id': equipment_id, 'vendor_id': service['vendor_id'],
                              'name': label, 'compatibility_group': group, 'capacity': unit_capacity})
            equipment_rule.append({'unitNumber': number, 'capacity': unit_capacity, 'equipmentId': equipment_id})

        inventory_type = 'SHARED_CAPACITY_UNITS' if equipment_rule else 'PERSON_LIMIT'
        capacity = unit_count * unit_capacity if equipment_rule else template['capacity']
        rules = [{'dayOfWeek': day, 'startTime': start, 'endTime': end,
                  'inventoryType': inventory_type, 'capacity': None if equipment_rule else capacity,
                  'units': equipment_rule} for day in days for start, end in times]
        schedules.append({'service_id': service_id, 'starts_on': today.isoformat(),
                          'active': True, 'weekly_rules': rules})

        for offset in range(horizon_days):
            day = today + timedelta(days=offset)
            for start, end in times:
                clock = time.fromisoformat(start)
                if datetime.combine(day, clock) <= now or (service_id, day.isoformat(), clock) in existing_departures:
                    continue
                slot_id = scheduled_slot_id(service_id, day, start)
                if slot_id in existing_slot_ids:
                    if (service_id, day.isoformat(), clock) in existing_departures:
                        continue
                    slot_id = str(uuid.uuid5(SLOT_NAMESPACE, f'{service_id}|{day}|{start}|schedule'))
                existing_slot_ids.add(slot_id)
                slots.append({'id': slot_id, 'service_id': service_id, 'date': day.isoformat(),
                              'start_time': start, 'end_time': end, 'capacity': capacity,
                              'booked_count': 0, 'status': 'OPEN', 'inventory_type': inventory_type})
                for rule in equipment_rule:
                    number = rule['unitNumber']
                    units.append({'id': str(uuid.uuid5(SLOT_NAMESPACE, f'{slot_id}|unit|{number}')),
                                  'slot_id': slot_id, 'unit_number': number, 'capacity': rule['capacity'],
                                  'booked_count': 0, 'equipment_id': rule['equipmentId']})

    markers = [{'slot_id': slot['id']} for slot in slots]
    schedule_ids = {t: [] for t in SCHEDULE_TABLES}
    for table, rows, timestamped in (
            ('vendor_equipment', equipment, False),
            ('service_operating_schedules', schedules, False),
            ('service_slots', slots, True),
            ('service_slot_units', units, True),
            ('service_operating_schedule_slots', markers, False)):
        if not rows:
            continue
        pk = pk_col(table)
        columns = ','.join(rows[0])
        timestamps = ',created_at,updated_at' if timestamped else ''
        clock = ',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP' if timestamped else ''
        inserted = session.query(f"""
            WITH inserted AS (
                INSERT INTO public.{table} ({columns}{timestamps})
                SELECT {columns}{clock}
                FROM jsonb_populate_recordset(NULL::public.{table}, {jlit(rows)})
                RETURNING "{pk}"
            ) SELECT coalesce(json_agg("{pk}"),'[]'::json) FROM inserted
            """)
        require(len(inserted) == len(rows), f'Demo operating schedule insert incomplete: {table}')
        schedule_ids[table].extend(inserted)

    return ({'services': len(schedules), 'horizonDays': horizon_days,
             'departures': len(slots), 'equipment': len(equipment), 'slotUnits': len(units),
             'through': (today + timedelta(days=horizon_days - 1)).isoformat()}, schedule_ids)


def keep_parents(session, refs):
    # Follow only parents of protected rows. Unrelated business children remain replaceable.
    while True:
        added = 0
        for child, column, parent in refs:
            missing = session.query(f"SELECT to_json(count(*)) FROM public.{child} c JOIN pg_temp.demo_reset_keep k ON k.table_name={lit(child)} AND k.id=c.id "
                                    f'WHERE c."{column}" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.{parent} p WHERE p.id=c."{column}")')
            require(missing == 0, 'Protected configuration contains a dangling reference in ' + child)
            added += session.query(f"WITH added AS (INSERT INTO pg_temp.demo_reset_keep SELECT DISTINCT {lit(parent)},p.id FROM public.{child} c "
                                   f"JOIN pg_temp.demo_reset_keep k ON k.table_name={lit(child)} AND k.id=c.id JOIN public.{parent} p ON p.id=c.\"{column}\" "
                                   'ON CONFLICT DO NOTHING RETURNING id) SELECT to_json(count(*)) FROM added')
        if not added:
            break


def keep_immutable_sales(session, refs, base_rows):
    # V39 never permits deleting a non-draft sale. Keep an exact fixture match
    # and its FK closure. The configuration closure was validated separately.
    if not session.query("SELECT to_json(count(*)) FROM flash_sales WHERE status<>'DRAFT'"):
        return
    sales = json.loads((TRANS_DIR / 'discounts.json').read_bytes())['flash_sales']
    columns = sorted(sales[0])
    require(all(re.fullmatch('[a-z_]+', key) for key in columns), 'Invalid Flash Sale column')
    same = ' AND '.join(f't."{k}" IS NOT DISTINCT FROM f."{k}"' for k in columns)
    unmatched = session.query(f"""SELECT to_json(count(*)) FROM public.flash_sales t
        WHERE t.status<>'DRAFT' AND (t.campaign_id IS NOT NULL OR NOT EXISTS (
            SELECT 1 FROM {source('flash_sales', sales)} f WHERE {same})
            OR NOT EXISTS (SELECT 1 FROM users u JOIN {source('users',base_rows['users'])} a USING(id)
                WHERE u.id=t.created_by AND u.email=a.email AND u.role=a.role AND u.password_hash IS NOT NULL))""")
    require(not unmatched, 'Immutable Flash Sale conflict. Use an isolated, fresh demo database.')
    session.send("INSERT INTO pg_temp.demo_reset_keep SELECT 'flash_sales',id FROM flash_sales "
                 "WHERE status<>'DRAFT' ON CONFLICT DO NOTHING")
    keep_parents(session, refs)


def execute_replace(session, base_rows, trans_rows, demo_password):
    reviewed = replacement_inventory(session)
    tables = list(reviewed['classification'])
    identity = session.query("SELECT json_build_object('database',current_database(),'schema','public','flyway',"
                             "(SELECT coalesce(max(version::int),0)::text FROM public.flyway_schema_history WHERE success),"
                             "'failed',(SELECT count(*) FROM public.flyway_schema_history WHERE NOT success))")
    validate_identity(identity, identity['database'])
    flyway_ver = int(identity['flyway'])
    if 81 <= flyway_ver <= 85:
        spec = reviewed['unifiedMigration']
        require(session.query("SELECT to_json(count(*)) FROM flyway_schema_history WHERE success AND version='81'"
                              f" AND checksum={spec['checksum']} AND script={lit(spec['script'])}") == 1,
                'Unexpected V81 migration')
        if flyway_ver >= 82:
            migrations = json.loads((ROOT / 'unified.json').read_text(encoding='utf8'))['flyway']
            for version in range(82, flyway_ver + 1):
                script, checksum = migrations[str(version)]
                require(session.query("SELECT to_json(count(*)) FROM flyway_schema_history WHERE success"
                                      f" AND version={lit(str(version))} AND checksum={int(checksum)} AND script={lit(script)}") == 1,
                        f'Unexpected V{version} migration')
    else:
        require(flyway_ver == REPLACEMENT_FLYWAY_VERSION, 'Replacement requires reviewed V80 through V85')
    session.send('CREATE TEMP TABLE demo_reset_keep(table_name text NOT NULL,id uuid NOT NULL,PRIMARY KEY(table_name,id)) ON COMMIT DROP')
    for table in PROTECTED_TABLES:
        if table != 'flyway_schema_history':
            session.send(f"INSERT INTO pg_temp.demo_reset_keep SELECT {lit(table)},id FROM public.{table}")
    session.send("INSERT INTO pg_temp.demo_reset_keep SELECT 'categories',c.id FROM public.categories c JOIN public.category_safety_rules r ON r.category_slug=c.slug ON CONFLICT DO NOTHING")
    refs = protected_references(reviewed)
    keep_parents(session, refs)
    protected_users = set(session.query("SELECT coalesce(json_agg(id),'[]'::json) FROM pg_temp.demo_reset_keep WHERE table_name='users'"))
    require(not protected_users.intersection(u['id'] for u in base_rows['users']),
            'Protected fixture account conflict; credentials will not be overwritten')
    keep_immutable_sales(session, refs, base_rows)
    # --replace recreates demo accounts with the supplied credential. V39 requires
    # retaining some of these rows in place. Never touch a configuration account.
    retained = set(session.query("SELECT coalesce(json_agg(id),'[]'::json) FROM pg_temp.demo_reset_keep WHERE table_name='users'"))
    import bcrypt
    for user in base_rows['users']:
        if user['id'] not in retained - protected_users:
            continue
        require(user['email'].endswith('@danasea.test'), 'Expected a Legacy fixture identity')
        identity = (f"id={lit(user['id'])}::uuid AND email={lit(user['email'])} "
                    f"AND role={lit(user['role'])} AND full_name={lit(user['full_name'])}")
        old = session.query(f"SELECT to_json(password_hash) FROM users WHERE {identity}")
        require(bool(old), 'Refusing to provision unrelated or OAuth-only account')
        if not bcrypt.checkpw(demo_password.encode(), old.encode()):
            replacement = bcrypt.hashpw(demo_password.encode(), bcrypt.gensalt(10, prefix=b'2a')).decode()
            session.send(f"UPDATE users SET password_hash={lit(replacement)} WHERE {identity}")
    protected_tables = session.query("SELECT coalesce(json_agg(DISTINCT table_name),'[]'::json) FROM pg_temp.demo_reset_keep")
    snapshot_tables = sorted(set(PROTECTED_TABLES) | set(protected_tables))
    before = protected_snapshot(session, snapshot_tables)
    # Preflight permits replaceable old data to differ, but every protected fixture must match.
    audit = preflight_audit(session, base_rows, trans_rows)
    keep = session.query("SELECT coalesce(json_agg(json_build_object('table',table_name,'id',id)),'[]'::json) FROM pg_temp.demo_reset_keep")
    protected_ids = {(r['table'], r['id']) for r in keep}
    require(not any((c['table'], c['id']) in protected_ids for c in audit['fatalConflicts']),
            'Protected fixture conflict; configuration will not be overwritten')
    for table, column in (('users', 'email'), ('categories', 'slug'), ('vendors', 'user_id')):
        fixtures = dict(base_rows, **trans_rows)[table]
        collision = session.query(f"SELECT to_json(count(*)) FROM public.{table} t JOIN pg_temp.demo_reset_keep k ON k.table_name={lit(table)} AND k.id=t.id "
                                  f"JOIN {source(table, fixtures)} e ON t.\"{column}\"=e.\"{column}\" WHERE t.id<>e.id")
        require(collision == 0, 'Protected fixture natural-key conflict in ' + table)
    remaining = set(tables) - set(PROTECTED_TABLES)
    dependencies = {(fk['child'].removeprefix('public.'), fk['parent'].removeprefix('public.')) for fk in reviewed['schema']['foreignKeys']}
    deleted = {}
    while remaining:
        ready = sorted(t for t in remaining if not any(child in remaining and child != t and parent == t for child, parent in dependencies))
        require(bool(ready), 'Unreviewed cyclic replacement dependencies')
        for table in ready:
            condition = f" WHERE NOT EXISTS(SELECT 1 FROM pg_temp.demo_reset_keep k WHERE k.table_name={lit(table)} AND k.id=t.id)" if table in protected_tables else ''
            deleted[table] = session.query(f'WITH removed AS (DELETE FROM public.{table} t' + condition + ' RETURNING 1) SELECT to_json(count(*)) FROM removed')
            remaining.remove(table)
    rebase_reschedule_fixtures(base_rows, trans_rows, db_now_vn(session))
    clean_audit = preflight_audit(session, base_rows, trans_rows)
    result = execute_sync(session, base_rows, trans_rows, clean_audit, demo_password)
    # Re-read all fixtures, relationships, amounts and statuses before the caller can commit.
    validated = preflight_audit(session, base_rows, trans_rows)
    require(validated['status'] == 'PREFLIGHT_PASS' and all(v['presentInDb'] == v['expected'] and v['conflicts'] == 0 for v in validated['tables'].values()),
            'Replacement canonical fixture verification failed')
    expected_canonical = sum(len(rs) for rs in base_rows.values()) + sum(len(rs) for rs in trans_rows.values())
    require(result['totalVerifiedInDb'] == expected_canonical, f'Replacement requires {expected_canonical} canonical rows')
    historical = {i['slot_id'] for i in trans_rows['booking_items']}
    today = db_now_vn(session).date().isoformat()
    require(all(s['date'] > today for s in base_rows['service_slots'] if s['id'] not in historical), 'Replacement requires future demo slots')
    schedule_summary, sched_extra_ids = seed_demo_operating_schedule(session, base_rows)
    result['demoOperatingSchedule'] = schedule_summary
    for tbl, ids in sched_extra_ids.items():
        result['scheduleIds'].setdefault(tbl, []).extend(ids)
    after = protected_snapshot(session, snapshot_tables)
    require(before == after, 'Protected configuration fingerprint changed; replacement rolled back')
    session.send('SET CONSTRAINTS ALL IMMEDIATE')
    result.update(status='REPLACE_SUCCESS', deletedByTable=deleted,
                  preservedByTable={t: v['count'] for t, v in before.items()},
                  protectedFingerprint=hashlib.sha256(json.dumps(before, sort_keys=True).encode()).hexdigest())
    result['_protectedIds'] = protected_ids
    return result


def fsync_directory(path):
    if not hasattr(os, 'O_DIRECTORY'):
        return
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write_pending_receipt(path, receipt):
    require(not path.is_symlink(), 'Pending receipt must not be a symlink')
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf8') as stream:
        json.dump(receipt, stream, indent=2)
        stream.flush()
        os.fsync(stream.fileno())
    fsync_directory(path.parent)


def validate_modes(args):
    require(not args.database.startswith('danasea_unified_') or args.validate_only,
            'An isolated unified database requires --unified')
    require(not args.replace or ((args.dry_run or args.apply) and not args.cleanup and not args.validate_only),
            '--replace requires --dry-run or --apply and cannot be combined with cleanup/preflight')
    require(not args.cleanup or args.dry_run or args.apply, 'Cleanup requires --dry-run or --apply')


def row_fingerprints(session, table, ids):
    if not ids:
        return {}
    id_values = list(ids)
    pk = pk_col(table)
    if len(id_values) > 500:
        return session.query(
            f'SELECT coalesce(json_object_agg(t."{pk}",md5(to_jsonb(t)::text)), \'{{}}\'::json) '
            f'FROM public.{table} t JOIN jsonb_array_elements_text({jlit(id_values)}) x ON t."{pk}" = x::uuid')
    id_list = ','.join(lit(i) + '::uuid' for i in id_values)
    return session.query(
        f'SELECT coalesce(json_object_agg("{pk}",md5(to_jsonb(t)::text)), \'{{}}\'::json) '
        f'FROM public.{table} t WHERE "{pk}" IN ({id_list})')


def ownership_target(args):
    return {'database': args.database, 'endpoint': args.docker_container or f'{args.host}:{args.port}'}


def load_ownership(args, base, trans):
    path = args.ownership_file
    if path is None:
        require(not args.cleanup and not args.apply, '--ownership-file outside the package is required for apply/cleanup')
        return {}
    require(not path.resolve().is_relative_to(ROOT), 'Keep ownership receipt outside the handoff package')
    if not path.exists():
        require(not args.cleanup, 'Missing import ownership receipt; cleanup is forbidden')
        return {}
    data = json.loads(path.read_text(encoding='utf8'))
    require(data.get('target') == ownership_target(args) and data.get('version') == 1, 'Ownership receipt target/version mismatch')
    rows = dict(base, **trans)
    require(set(data.get('owned', {})) == set(ALL_TABLES), 'Incomplete ownership receipt')
    for table, records in data['owned'].items():
        allowed = {r['id'] for r in rows[table]} - (FLYWAY_BASELINE_CATEGORIES if table == 'categories' else set())
        require(set(records).issubset(allowed) and all(re.fullmatch('[0-9a-f]{32}', v) for v in records.values()), 'Invalid ownership receipt IDs/fingerprints')
    for ext_key, valid_tables in (('extendedOwned', set(EXTENDED_TABLE_ORDER)), ('scheduleOwned', set(SCHEDULE_TABLES))):
        if ext_key in data:
            require(isinstance(data[ext_key], dict) and set(data[ext_key]).issubset(valid_tables), f'Invalid {ext_key} tables')
            for table, records in data[ext_key].items():
                require(isinstance(records, dict) and all(str(uuid.UUID(i)) == i and re.fullmatch('[0-9a-f]{32}', v) for i, v in records.items()),
                        f'Invalid {ext_key} IDs/fingerprints in {table}')
    allowed_dates = {s['id'] for s in base['service_slots']} - {i['slot_id'] for i in trans['booking_items']}
    require(set(data.get('slotDates', {})).issubset(allowed_dates), 'Invalid ownership slot dates')
    return data


def execute_cleanup(session, base_rows, trans_rows, ownership=None):
    require(ownership and ownership.get('owned'), 'Cleanup requires the original import ownership receipt')

    lock_tables = sorted(set(ALL_TABLES) | set(EXTENDED_TABLE_ORDER) | set(SCHEDULE_TABLES))
    session.send('LOCK TABLE ' + ','.join('public.' + t for t in lock_tables) + ' IN SHARE ROW EXCLUSIVE MODE')

    for table in ALL_TABLES:
        current = row_fingerprints(session, table, ownership['owned'][table])
        require(all(ownership['owned'][table][i] == digest for i, digest in current.items()),
                'Cleanup blocked: imported row changed in ' + table)
    for ext_key in ('extendedOwned', 'scheduleOwned'):
        for table, expected in ownership.get(ext_key, {}).items():
            if not expected:
                continue
            current = row_fingerprints(session, table, expected)
            require(all(expected[i] == digest for i, digest in current.items()),
                    'Cleanup blocked: imported row changed in ' + table)

    owned_by_table = {t: set(ownership['owned'].get(t, {})) for t in ALL_TABLES}
    for ext_key in ('extendedOwned', 'scheduleOwned'):
        for table, records in ownership.get(ext_key, {}).items():
            owned_by_table.setdefault(table, set()).update(records)
    # A receipt conveys ownership, not permission to delete immutable sale history.
    # Preserve its full parent closure even after the first import on a fresh DB.
    session.send('CREATE TEMP TABLE demo_reset_keep(table_name text NOT NULL,id uuid NOT NULL,PRIMARY KEY(table_name,id)) ON COMMIT DROP')
    reviewed = json.loads((ROOT / 'expected_database_schema.json').read_bytes())
    keep_immutable_sales(session, protected_references(reviewed), base_rows)
    pinned = session.query("SELECT coalesce(json_agg(json_build_array(table_name,id)),'[]'::json) FROM pg_temp.demo_reset_keep")
    for table, key in pinned:
        owned_by_table.get(table,set()).discard(key)
    all_owned_ids = {i for records in owned_by_table.values() for i in records}

    # Explicitly inspect cascading references, including tables outside this package.
    fks = session.query("SELECT coalesce(json_agg(x),'[]'::json) FROM (SELECT c.conrelid::regclass::text child, "
                        "c.confrelid::regclass::text parent, a.attname col, cardinality(c.conkey) n "
                        "FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1] "
                        "WHERE c.contype='f' AND c.confrelid IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace)) x")
    # V1 leaves several application relationships without FK constraints (including refresh_tokens).
    columns = session.query("SELECT json_agg(json_build_object('child',c.table_name,'col',c.column_name)) "
                            "FROM information_schema.columns c JOIN information_schema.tables t "
                            "ON t.table_schema=c.table_schema AND t.table_name=c.table_name "
                            "WHERE c.table_schema='public' AND t.table_type='BASE TABLE' AND c.data_type='uuid'")
    known = {(f['child'].removeprefix('public.'), f['col']) for f in fks}
    for col in columns:
        # Package UUIDs are globally unique. Also cover legacy and polymorphic UUID references.
        if col['col'] != 'id' and (col['child'], col['col']) not in known:
            fks.append(dict(col, parent='__owned__', n=1))
    for fk in fks:
        parent = fk['parent'].removeprefix('public.')
        child = fk['child'].removeprefix('public.')
        ids = all_owned_ids if parent == '__owned__' else owned_by_table.get(parent, set())
        if not ids:
            continue
        require(fk['n'] == 1 and all(re.fullmatch('[a-z_]+', x) for x in (parent, child, fk['col'])), 'Unsupported cleanup FK; manual review required')
        parent_ids = ','.join(lit(i) + '::uuid' for i in ids)
        owned_children = owned_by_table.get(child, set())
        child_pk = pk_col(child)
        exclude = f' AND "{child_pk}" NOT IN (' + ','.join(lit(i) + '::uuid' for i in owned_children) + ')' if owned_children else ''
        external = session.query(f'SELECT to_json(count(*)) FROM public.{child} WHERE "{fk["col"]}" IN ({parent_ids}){exclude}')
        require(external == 0, 'Cleanup blocked: non-owned references in ' + child)

    deleted_counts = {}
    ext_owned = ownership.get('extendedOwned', {})
    sched_owned = ownership.get('scheduleOwned', {})
    for table in EXTRA_CLEANUP_ORDER:
        combined = []
        if table in ext_owned:
            combined.extend(ext_owned.get(table, {}))
        if table in sched_owned:
            combined.extend(sched_owned.get(table, {}))
        target_ids = [key for key in dict.fromkeys(combined) if key in owned_by_table[table]]
        if not target_ids:
            continue
        pk = pk_col(table)
        id_list = ','.join(lit(i) + '::uuid' for i in target_ids)
        deleted = session.query(
            f'WITH removed AS (DELETE FROM public.{table} WHERE "{pk}" IN ({id_list}) RETURNING "{pk}") '
            f'SELECT to_json(count(*)) FROM removed')
        deleted_counts[table] = deleted_counts.get(table, 0) + deleted

    for table in REVERSE_CLEANUP_ORDER:
        target_ids = [i for i in owned_by_table[table]
                      if table != 'categories' or i not in FLYWAY_BASELINE_CATEGORIES]

        if not target_ids:
            deleted_counts.setdefault(table, 0)
            continue

        id_list = ','.join(lit(i) + '::uuid' for i in target_ids)
        deleted = session.query(
            f"WITH removed AS (DELETE FROM public.{table} WHERE id IN ({id_list}) RETURNING id) "
            f"SELECT to_json(count(*)) FROM removed")
        deleted_counts[table] = deleted_counts.get(table, 0) + deleted

    return {
        'status': 'CLEANUP_SUCCESS',
        'deletedCounts': deleted_counts,
        'totalDeleted': sum(deleted_counts.values())
    }


def verify_backup(backup_path, docker_container=None):
    if backup_path is None:
        return
    require(backup_path.is_file(), f"Backup file not found: {backup_path}")
    with backup_path.open('rb') as stream:
        raw = stream.read(16)
    require(raw.startswith(b'PGDMP'), "Backup file is not a valid PostgreSQL custom archive (magic header PGDMP mismatch)")
    command = ['docker', 'exec', '-i', docker_container, 'pg_restore', '--list'] if docker_container else ['pg_restore', '--list']
    try:
        with backup_path.open('rb') as stream:
            result = subprocess.run(command, stdin=stream, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30)
        require(result.returncode == 0 and b'TOC Entries:' in result.stdout, 'Cannot verify backup archive with pg_restore')
    except OSError:
        raise ValueError('pg_restore is required to verify backup archive') from None


def build_parser():
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument('--unified', action='store_true', help='Legacy + Q4 on a fresh V81 demo DB. Defaults to rollback.')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--validate-only', '--preflight', dest='validate_only', action='store_true', default=False,
                      help='Read-only preflight audit of schema, Flyway V43, and existing records (default)')
    mode.add_argument('--dry-run', action='store_true',
                      help='Simulate full import & URL reconciliation in a transaction, then automatically ROLLBACK')
    mode.add_argument('--apply', action='store_true',
                      help='Commit demo data and URL reconciliation to database (requires --confirm-backup or --backup-file)')

    parser.add_argument('--replace', action='store_true', help='Atomically replace reviewed application data, preserving configuration; requires --dry-run or --apply')

    parser.add_argument('--cleanup', action='store_true',
                        help='Delete demo records by UUID in reverse FK order (use with --dry-run or --apply)')

    parser.add_argument('--host', default='127.0.0.1', help='PostgreSQL host (default: 127.0.0.1)')
    parser.add_argument('--port', type=int, default=5432, help='PostgreSQL port (default: 5432)')
    parser.add_argument('--database', default='danasea', help='Target database name (default: danasea)')
    parser.add_argument('--user', default='postgres', help='PostgreSQL user (default: postgres)')
    parser.add_argument('--docker-container', help='Connect via docker exec to specified PostgreSQL container')

    parser.add_argument('--confirm-backup', action='store_true',
                        help='Explicit acknowledgment that a verified database backup exists before applying changes')
    parser.add_argument('--backup-file', type=Path,
                        help='Path to a pg_dump custom archive file for verification before applying changes')

    parser.add_argument('--demo-password-stdin', action='store_true', help='Read demo user password from stdin')
    parser.add_argument('--db-password-stdin', action='store_true', help='Read database password from stdin')
    parser.add_argument('--ownership-file', type=Path, help='Private import ownership receipt outside this package; required for apply/cleanup; reuse on re-import')

    return parser


def validate_host_profile(args, profile):
    # Never silently switch a signed legacy replacement to the unified dataset.
    if profile is None:
        return
    require(profile in ('legacy', 'unified'), 'Unsupported DANASEA_DEMO_PROFILE')
    require((profile == 'unified') == args.unified,
            'DANASEA_DEMO_PROFILE conflicts with the requested import mode')


def main():
    parser = build_parser()
    args = parser.parse_args()
    validate_host_profile(args, os.environ.get('DANASEA_DEMO_PROFILE'))

    if args.unified:
        manifest()
        # -I excludes the script directory in the signed demo runtime.
        sys.path.insert(0, str(ROOT))
        from unified_v81 import run
        run(args)
        return
    validate_modes(args)
    if not args.dry_run and not args.apply and not args.cleanup:
        args.validate_only = True

    require(not args.cleanup or args.dry_run or args.apply, 'Cleanup requires --dry-run or --apply')
    manifest()
    verify_backup(args.backup_file, args.docker_container)

    base_rows, trans_rows, manifest_data = load_fixtures()
    ownership = load_ownership(args, base_rows, trans_rows)
    prepare_slots(base_rows, trans_rows, {} if args.replace else ownership)

    if getattr(args, 'docker_container', None) is None:
        if os.environ.get('PGPASSWORD'):
            args.db_password = os.environ.get('PGPASSWORD')
        elif args.db_password_stdin:
            args.db_password = sys.stdin.readline().rstrip('\r\n')
        elif sys.stdin.isatty():
            args.db_password = getpass.getpass(f"PostgreSQL password for {args.user}@{args.host}:{args.port}/{args.database} (hidden): ")
        else:
            args.db_password = None

    if args.validate_only:
        session = Session(args, readonly=True)
        try:
            now_vn = db_now_vn(session)
            prepare_slots(base_rows, trans_rows, ownership, today=now_vn.date())
            rebase_reschedule_fixtures(base_rows, trans_rows, now_vn)
            report = preflight_audit(session, base_rows, trans_rows)
            validate_identity(report['identity'], args.database)
            session.finish(commit=False)
        finally:
            session.close()
        print(json.dumps(report, indent=2))
        require(report['status'] == 'PREFLIGHT_PASS', 'Preflight blocked; inspect conflicts/schema in report')
        return

    if args.cleanup:
        if args.apply:
            require(args.confirm_backup or args.backup_file,
                    'Production safety: --confirm-backup or --backup-file is required before cleanup --apply')
        session = Session(args, readonly=False)
        try:
            audit = preflight_audit(session, base_rows, trans_rows)
            validate_identity(audit['identity'], args.database)
            result = execute_cleanup(session, base_rows, trans_rows, ownership)
            session.finish(commit=args.apply)
        finally:
            session.close()
        result['transaction'] = 'COMMITTED' if args.apply else 'ROLLED_BACK'
        print(json.dumps(result, indent=2))
        return

    # Dry-run or Apply sync workflow
    if args.apply:
        require(args.confirm_backup or args.backup_file,
                'Production safety: --confirm-backup or --backup-file is required before --apply')

    demo_password = resolve_demo_password(args)

    # Validate receipt writability before committing; a lost receipt must never enable cleanup.
    if args.apply:
        require(args.ownership_file.parent.is_dir(), 'Ownership receipt parent directory must exist')
        receipt_temp = args.ownership_file.with_suffix(args.ownership_file.suffix + '.pending')
    if args.apply:
        require(not receipt_temp.exists(), 'Existing pending receipt; inspect transaction/recovery state before retry')
    commit_attempted = False
    pending_created = False

    session = Session(args, readonly=False)
    try:
        now_vn = db_now_vn(session)
        prepare_slots(base_rows, trans_rows, {} if args.replace else ownership, today=now_vn.date())
        rebase_reschedule_fixtures(base_rows, trans_rows, now_vn)
        audit = preflight_audit(session, base_rows, trans_rows)
        validate_identity(audit['identity'], args.database)
        require(audit['flywayCompliant'],
                f"Target database Flyway version is {audit['identity']['flyway']} (< 43). Apply migrations V25-V43 first.")
        require(args.replace or audit['conflictsCount'] == 0,
                f"Found {audit['conflictsCount']} data conflicts. Refusing to overwrite.")
        if args.apply:
            write_pending_receipt(receipt_temp, {'version': 1, 'target': ownership_target(args), 'state': 'PREPARING',
                                                  'operationId': uuid.uuid4().hex, 'replacement': args.replace})
            pending_created = True

        result = execute_replace(session, base_rows, trans_rows, demo_password) if args.replace else execute_sync(session, base_rows, trans_rows, audit, demo_password)
        if args.apply:
            require(result['applyReadiness'] == 'READY',
                    f"Apply blocked: {result['reviewParents']['unexpectedOrphan']} reviews without a verified parent")
        protected_ids = result.pop('_protectedIds', set())
        owned = {t: {} if args.replace else dict(ownership.get('owned', {}).get(t, {})) for t in ALL_TABLES}
        for t, ids in result.pop('insertedIds').items():
            if t == 'categories':
                ids = [i for i in ids if i not in FLYWAY_BASELINE_CATEGORIES]
            ids = [i for i in ids if (t, i) not in protected_ids]
            owned[t].update(row_fingerprints(session, t, ids))
        extended_owned = {} if args.replace else {t: dict(v) for t, v in ownership.get('extendedOwned', {}).items()}
        for t, ids in result.pop('extendedIds', {}).items():
            if ids:
                extended_owned.setdefault(t, {}).update(row_fingerprints(session, t, ids))
        schedule_owned = {} if args.replace else {t: dict(v) for t, v in ownership.get('scheduleOwned', {}).items()}
        for t, ids in result.pop('scheduleIds', {}).items():
            if ids:
                schedule_owned.setdefault(t, {}).update(row_fingerprints(session, t, ids))
        receipt = {'version': 1, 'target': ownership_target(args), 'owned': owned,
                   'slotDates': {s['id']: s['date'] for s in base_rows['service_slots']
                                 if s['id'] not in {i['slot_id'] for i in trans_rows['booking_items']}}}
        if extended_owned:
            receipt['extendedOwned'] = extended_owned
        if schedule_owned:
            receipt['scheduleOwned'] = schedule_owned
        if args.apply:
            receipt['state'] = 'COMMIT_PENDING'
            receipt['replacement'] = args.replace
            receipt['operationId'] = json.loads(receipt_temp.read_text(encoding='utf8'))['operationId']
            receipt_writing = receipt_temp.with_suffix(receipt_temp.suffix + '.writing')
            write_pending_receipt(receipt_writing, receipt)
            os.replace(receipt_writing, receipt_temp)
            fsync_directory(receipt_temp.parent)
        commit_attempted = args.apply
        session.finish(commit=args.apply)
    finally:
        session.close()
        if pending_created and not commit_attempted:
            receipt_temp.unlink()
            fsync_directory(receipt_temp.parent)

    if args.apply:
        os.replace(receipt_temp, args.ownership_file)
        fsync_directory(args.ownership_file.parent)

    result['transaction'] = 'COMMITTED' if args.apply else 'ROLLED_BACK'
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    if sys.argv[1:3] == ['--profile', 'q4']:
        from q4_profile import main as q4_main

        sys.exit(q4_main(sys.argv[3:]))
    try:
        main()
    except Exception as exc:
        print('BLOCKED: ' + (str(exc) if isinstance(exc, ValueError)
                             else type(exc).__name__ + '; execution error'), file=sys.stderr)
        sys.exit(1)
