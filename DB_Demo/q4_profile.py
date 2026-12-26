"""Private Q4 dry-run profile. The CLI entry point is install_demo_data.py."""
import argparse
from collections import Counter
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import uuid
from zipfile import ZipFile

from install_demo_data import jlit, lit

ARCHIVE_SHA256 = '1671ec2462a351f4f897dafe237635e0d5f3afc8f202a1c407f2c347a951e513'
GROUPS = ('catalog', 'commerce', 'experience', 'profile', 'settlement')
MAX_ZIP_BYTES = 2 * 1024 * 1024
MAX_CONTENT_BYTES = 12 * 1024 * 1024
SEED_KEYS = {
    'users': ('id',), 'vendors': ('id',), 'categories': ('id',),
    'category_safety_rules': ('category_slug',),
    'system_configs': ('key',), 'commission_rules': ('rule_code',),
}
# Pristine Flyway V81 seed fingerprint, excluding timestamps and credentials.
SEED_HASHES = {
    'users': '5700a4a0c6cba0c3111f6bc6445961a0bc5f8f8459d0ed74d7489f9c58889d29',
    'vendors': '93fb2ed221efe56d23cc97dc40691f1d68ffb0d39d166f5108c5a96bcc43199c',
    'categories': '3106ce66c523f5a4891401ba267055e804ac06ded55236a5970bb219f6977d48',
    'category_safety_rules': '987237f6024b436d7cac6719465853d25f3c054fa63a2c30c2b36669f87320f8',
    'system_configs': '7514e814cf029bb902b749d2c44c821f475f364721814f628583e633206ca26d',
    'commission_rules': 'd947a1bcd190c4902f739741787152334022782bca6a632e96fda1c2cf11f832',
}
PRIMARY_KEYS = {
    'service_operating_schedules': ('service_id',),
    'service_operating_schedule_slots': ('slot_id',),
    'service_slot_options': ('slot_id', 'option_id'),
    'flash_sale_hold_requests': ('customer_id', 'request_key'),
}
ASSET_COUNTS = {'service_images': 72, 'vendor_documents': 27, 'service_safety_documents': 24}

class ReviewBlock(ValueError):
    """Only the stable public reason code can enter the report."""

def need(condition, code):
    if not condition:
        raise ReviewBlock(code)

def decode_json(data):
    def unique(items):
        result = dict(items)
        need(len(result) == len(items), 'DUPLICATE_JSON_KEY')
        return result
    return json.loads(data, object_pairs_hook=unique)

def unpack(data):
    with ZipFile(io.BytesIO(data)) as archive:
        files = archive.infolist()
        expected = {'DB_Demo_Q4/data/' + group + '.json' for group in GROUPS}
        required = expected | {'DB_Demo_Q4/MANIFEST.sha256'}
        ignored = {'DB_Demo_Q4/' + name for name in
                   ('README.md', 'import_fixture.py', 'requirements.txt', '.gitattributes', '.gitignore')}
        names = {f.filename for f in files}
        need(len(names) == len(files) and required <= names <= required | ignored, 'ZIP_MEMBERS')
        need(sum(f.file_size for f in files) <= MAX_CONTENT_BYTES, 'ZIP_SIZE')
        need(archive.testzip() is None, 'ZIP_CRC')
        lines = archive.read('DB_Demo_Q4/MANIFEST.sha256').decode('ascii').splitlines()
        need(len(lines) == len(expected), 'MANIFEST_COVERAGE')
        entries = {}
        for line in lines:
            parts = line.split()
            need(len(parts) == 2, 'MANIFEST_FORMAT')
            digest, name = parts
            full = 'DB_Demo_Q4/' + name
            need(full in expected and full not in entries, 'MANIFEST_ENTRY')
            payload = archive.read(full)
            need(hashlib.sha256(payload).hexdigest() == digest, 'CHECKSUM')
            entries[full] = decode_json(payload)
    return [entries['DB_Demo_Q4/data/' + group + '.json'] for group in GROUPS]

def load(path):
    with path.open('rb') as stream:
        data = stream.read(MAX_ZIP_BYTES + 1)
    need(len(data) <= MAX_ZIP_BYTES, 'ZIP_SIZE')
    groups = dict(zip(GROUPS, unpack(data)))
    need(hashlib.sha256(data).hexdigest() == ARCHIVE_SHA256, 'ZIP_FINGERPRINT')
    meta = groups.pop('profile')
    rows = {}
    for group in groups.values():
        need(not rows.keys() & group.keys(), 'DUPLICATE_TABLE')
        rows.update(group)
    verify_rows(meta, rows)
    return meta, rows

def unique_key(records, fields):
    keys = set()
    for row in records:
        key = tuple(row.get(field) for field in fields)
        need(None not in key and key not in keys, 'DUPLICATE_OR_MISSING_KEY')
        keys.add(key)

def verify_rows(meta, rows):
    need(rows.keys() == set(TABLES) and meta['schema'] == 81, 'FIXTURE_PROFILE')
    need(meta['row_counts'].keys() == rows.keys() == meta['source_checksums'].keys(), 'TABLE_COVERAGE')
    for table, records in rows.items():
        need(records and len(records) == meta['row_counts'][table], 'ROW_COUNT')
        fields = set(records[0])
        need(all(re.fullmatch('[a-z][a-z0-9_]*', field) for field in fields), 'COLUMN_NAME')
        need(all(row.keys() == fields for row in records), 'COLUMN_SHAPE')
        need(not fields & {'password_hash', 'token_hash', 'qr_token_hash'}, 'CREDENTIAL_COLUMN')
        key = PRIMARY_KEYS.get(table, ('id',))
        unique_key(records, key)
        for field in key:
            if field != 'request_key':
                need(all(str(uuid.UUID(row[field])) == row[field] for row in records), 'UUID')
        raw = json.dumps(records, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf8')
        need(hashlib.sha256(raw).hexdigest() == meta['source_checksums'][table], 'TABLE_CHECKSUM')
    for table, fields in (('users', ('email',)), ('reviews', ('sub_order_id',)),
                          ('service_slots', ('service_id', 'date', 'start_time'))):
        unique_key(rows[table], fields)
    need(all(len(rows[t]) == count for t, count in ASSET_COUNTS.items()), 'MEDIA_COUNT')
    for table in ASSET_COUNTS:
        key = 'url' if table == 'service_images' else 'file_url'
        need(all((r[key] or '').startswith('https://res.cloudinary.com/') for r in rows[table]), 'MEDIA_ORIGIN')
    need(all(len(rows[t]) == count for t, count in COUNTS.items()), 'SNAPSHOT_COUNT')
    need(not any(r['qr_secret'] for r in rows['sub_orders']), 'QR_SECRET')

TABLES=(
 'users','vendors','categories','category_safety_rules','system_configs','commission_rules',
 'services','service_options','service_images','service_safety_documents','vendor_documents',
 'service_slots','service_slot_units','service_slot_options','service_operating_schedules','service_operating_schedule_slots',
 'bookings','booking_items','booking_item_allocations','master_orders','sub_orders','discount_codes','discount_redemptions',
 'payments','refunds','invoices','settlements','settlement_line_items','payout_requests','reviews','notifications',
 'flash_sale_campaigns','flash_sales','flash_sale_hold_requests','flash_sale_allocations',
)
COUNTS={'master_orders':248,'sub_orders':307,'settlements':27,'settlement_line_items':319,
        'payout_requests':16,'reviews':133,'vendor_documents':27,'service_slots':1814,
        'flash_sale_campaigns':1,'flash_sales':3,'flash_sale_allocations':1}

REPORT_SQL="""
SELECT jsonb_build_object(
 'counts',jsonb_build_object(
  'master_orders',(SELECT count(*) FROM master_orders),'sub_orders',(SELECT count(*) FROM sub_orders),
  'settlements',(SELECT count(*) FROM settlements),'settlement_line_items',(SELECT count(*) FROM settlement_line_items),
  'payout_requests',(SELECT count(*) FROM payout_requests),'reviews',(SELECT count(*) FROM reviews),
  'vendor_documents',(SELECT count(*) FROM vendor_documents),'service_slots',(SELECT count(*) FROM service_slots),
  'flash_sale_campaigns',(SELECT count(*) FROM flash_sale_campaigns),'flash_sales',(SELECT count(*) FROM flash_sales),
  'flash_sale_allocations',(SELECT count(*) FROM flash_sale_allocations)),
 'timeouts',(SELECT count(*) FROM sub_orders WHERE status='CANCELLED' AND cancellation_reason='PAYMENT_TIMEOUT'),
 'money',jsonb_build_object(
  'order_total',(SELECT sum(total_amount) FROM master_orders),
  'paid',(SELECT sum(amount) FROM payments WHERE paid_at IS NOT NULL AND is_canonical),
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
      OR (r.customer_id,r.vendor_id,r.service_id) IS DISTINCT FROM (m.customer_id,s.vendor_id,s.service_id)
 ) THEN RAISE EXCEPTION 'Invalid review relationship'; END IF;
 IF (SELECT count(*) FROM settlement_line_items WHERE excluded_reason='DISPUTE_WINDOW_OPEN')<>67
 THEN RAISE EXCEPTION 'Unexpected settlement exclusion count'; END IF;
 IF (SELECT count(*) FROM sub_orders WHERE status='CANCELLED' AND cancellation_reason IS NULL)<>25
 THEN RAISE EXCEPTION 'Unexpected historical cancellation count'; END IF;
END $history$;
"""

def seed_query(table):
    value = "(to_jsonb(t)-ARRAY['created_at','updated_at','verified_at','password_hash'])::text"
    return f"""SELECT encode(sha256(convert_to(
      coalesce(string_agg({value},'|' ORDER BY {value} COLLATE "C"),''),'UTF8')),'hex')
      FROM public.{table} t"""

def reserve_and_consume(keys, columns, source):
    """Use both real V77 transitions. Outside the actual sale window PostgreSQL must reject the import."""
    selected = ','.join("'RESERVED'" if k == 'state' else f'"{k}"' for k in keys)
    return f"""IF EXISTS (SELECT 1 FROM {source} WHERE state IS DISTINCT FROM 'CONSUMED') THEN
                 RAISE EXCEPTION 'Only consumed allocation snapshots can be replayed';
               END IF;
               INSERT INTO public.flash_sale_allocations ({columns}) SELECT {selected} FROM {source};
               UPDATE public.flash_sale_allocations a SET state='CONSUMED', updated_at=f.updated_at
               FROM {source} f WHERE f.id=a.id AND a.state='RESERVED';"""


def restore_plan(meta, rows, database):
    fixtures, comparisons, pristine, writes, counts = [], [], [], [], []
    for table in TABLES:
        records = rows[table]
        keys = sorted(records[0])
        columns = ','.join(f'"{key}"' for key in keys)
        name = 'fixture_' + table
        fixtures.append(f"""CREATE TEMP TABLE {name} ON COMMIT DROP AS
          SELECT {columns} FROM jsonb_populate_recordset(NULL::public.{table},{jlit(records)});""")
        comparisons.append(f"""NOT EXISTS (
          (SELECT {columns} FROM public.{table} EXCEPT ALL SELECT {columns} FROM {name})
          UNION ALL
          (SELECT {columns} FROM {name} EXCEPT ALL SELECT {columns} FROM public.{table}))""")
        counts.append(f"'{table}', (SELECT count(*) FROM public.{table})")
        if table in SEED_KEYS:
            pristine.append(f"({seed_query(table)}) = '{SEED_HASHES[table]}'")
            if table == 'categories':
                # One statement respects the self-reference when inserting the whole category graph.
                assignments = ','.join(f'"{key}"=EXCLUDED."{key}"' for key in keys if key != 'id')
                writes.append(f"""INSERT INTO public.{table} ({columns}) SELECT {columns} FROM {name}
                    ON CONFLICT (id) DO UPDATE SET {assignments};""")
            else:
                natural = SEED_KEYS[table]
                join = ' AND '.join(f't."{key}"=f."{key}"' for key in natural)
                assignments = ','.join(f'"{key}"=f."{key}"' for key in keys if key not in natural)
                projected = ','.join(f'f."{key}"' for key in keys)
                writes.append(f"""UPDATE public.{table} t SET {assignments} FROM {name} f WHERE {join};
                    INSERT INTO public.{table} ({columns}) SELECT {projected} FROM {name} f
                    WHERE NOT EXISTS (SELECT 1 FROM public.{table} t WHERE {join});""")
        else:
            pristine.append(f'NOT EXISTS (SELECT 1 FROM public.{table})')
            if table == 'flash_sale_allocations':
                writes.append(reserve_and_consume(keys, columns, name))
            else:
                writes.append(f'INSERT INTO public.{table} ({columns}) SELECT {columns} FROM {name};')
    equivalent = ' AND '.join(comparisons)
    empty = ' AND '.join(pristine)
    count_sql = 'jsonb_build_object(' + ','.join(counts) + ')'
    simulate = f"""
    DO $verify$ BEGIN
      IF {equivalent} THEN
        INSERT INTO fixture_steps(status) VALUES ('NOOP');
      ELSIF {empty} THEN
        {' '.join(writes)}
        IF NOT ({equivalent}) THEN
          RAISE EXCEPTION USING ERRCODE='PDD02', MESSAGE='Stored rows differ';
        END IF;
        INSERT INTO fixture_steps(status) VALUES ('INSERT');
      ELSE
        RAISE EXCEPTION USING ERRCODE='PDD01', MESSAGE='Staging not pristine or identical';
      END IF;
    END $verify$;
    """
    return f"""
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL log_statement='none';
SET LOCAL log_duration=off;
SET LOCAL log_min_duration_statement=-1;
SET LOCAL log_min_duration_sample=-1;
SET LOCAL log_statement_sample_rate=0;
SET LOCAL log_transaction_sample_rate=0;
SET LOCAL log_min_error_statement='panic';
SET LOCAL log_parameter_max_length=0;
SET LOCAL log_parameter_max_length_on_error=0;
SET LOCAL client_min_messages='error';
SET LOCAL search_path=pg_catalog,public;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL statement_timeout='60s';
SET LOCAL lock_timeout='5s';
DO $target$ BEGIN
  IF current_database()<>{lit(database)}
     OR (SELECT jsonb_object_agg(version,jsonb_build_array(script,checksum))
           FROM public.flyway_schema_history WHERE success AND version IS NOT NULL)
        IS DISTINCT FROM {jlit(meta['flyway'])}
     OR EXISTS (SELECT 1 FROM public.flyway_schema_history WHERE NOT success)
     OR EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid())
  THEN RAISE EXCEPTION USING ERRCODE='PDD03', MESSAGE='Unexpected staging target or Flyway'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.flash_sale_allocations'::regclass
        AND tgname='flash_sale_allocation_guard' AND tgenabled='O')
  THEN RAISE EXCEPTION USING ERRCODE='PDD03', MESSAGE='Unexpected trigger state'; END IF;
END $target$;
LOCK TABLE {','.join('public.'+table for table in TABLES)} IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE fixture_before ON COMMIT DROP AS SELECT {count_sql} AS counts;
{' '.join(fixtures)}
CREATE TEMP TABLE fixture_steps(sequence bigint GENERATED ALWAYS AS IDENTITY, status text) ON COMMIT DROP;
{simulate}
{simulate}
SET CONSTRAINTS ALL IMMEDIATE;
{HISTORICAL_CHECKS}
DO $audit$ BEGIN
  IF ({REPORT_SQL}) IS DISTINCT FROM {jlit(meta['report'])}
    OR NOT EXISTS (SELECT 1 FROM fixture_steps WHERE sequence=2 AND status='NOOP')
  THEN RAISE EXCEPTION USING ERRCODE='PDD02', MESSAGE='Financial or idempotency check failed'; END IF;
END $audit$;
SELECT jsonb_build_object('profile','q4','status',(SELECT status FROM fixture_steps WHERE sequence=1),
  'idempotency',(SELECT status FROM fixture_steps WHERE sequence=2),'transaction','ROLLED_BACK',
  'before',(SELECT counts FROM fixture_before),'simulated_after',{count_sql},'report',({REPORT_SQL}));
ROLLBACK;
"""

def staging_command(args):
    need(bool(re.fullmatch(r'danasea_q4_fixture_[a-z0-9_]+', args.database)), 'TARGET_NAME')
    need(bool(re.fullmatch(r'danasea-[a-z0-9-]+', args.docker_container)), 'CONTAINER_NAME')
    inspected = subprocess.run(['docker', 'inspect', args.docker_container], capture_output=True, timeout=15)
    need(inspected.returncode == 0, 'CONTAINER_UNAVAILABLE')
    box, = json.loads(inspected.stdout)
    host = box['HostConfig']
    labels = box['Config']['Labels'] or {}
    tag = labels.get('danasea.purpose', '')
    need(host['NetworkMode'] == 'none' and not host['PortBindings'] and
         bool(re.fullmatch(r'danasea-(?:f[0-9]+|q4)-isolated', tag)), 'TARGET_NOT_ISOLATED')
    return ['docker', 'exec', '-i', args.docker_container, 'psql', '-X', '-qAt', '-w',
            '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate', '-U', args.user, '-d', args.database]

def execute(command, script):
    result = subprocess.run(command, input=script.encode('utf8'), capture_output=True, timeout=90)
    if result.returncode:
        # Report only a SQLSTATE. Raw PostgreSQL output can echo private values.
        match = re.search(rb'ERROR:\s+([A-Z0-9]{5})(?:\s|$)', result.stderr)
        state = match.group(1).decode() if match else 'UNKNOWN'
        return {'profile': 'q4', 'status': 'CONFLICT' if state in {'PDD01', '23505'} else 'BLOCKED',
                'sqlstate': state, 'transaction': 'ABORTED'}
    return decode_json(result.stdout)

def main(argv):
    parser = argparse.ArgumentParser(description='Q4 staging dry-run only')
    parser.add_argument('--archive', type=Path, required=True)
    parser.add_argument('--database', required=True)
    parser.add_argument('--docker-container', required=True)
    parser.add_argument('--user', required=True)
    parser.add_argument('--dry-run', action='store_true', help='Explicitly request the default rollback')
    args = parser.parse_args(argv)
    try:
        meta, rows = load(args.archive)
        report = execute(staging_command(args), restore_plan(meta, rows, args.database))
    except ReviewBlock as exc:
        report = {'profile': 'q4', 'status': 'BLOCKED', 'reason': str(exc)}
    except Exception as exc:
        report = {'profile': 'q4', 'status': 'BLOCKED', 'reason': type(exc).__name__}
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report['status'] in {'INSERT', 'NOOP'} else 1
