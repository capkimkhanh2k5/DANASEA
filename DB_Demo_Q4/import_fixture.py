"""Q4 fixture bootstrap for a fresh, isolated PostgreSQL database."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parent
EXTRA={}
SEED={'users':('id',),'vendors':('id',),'categories':('id',),'category_safety_rules':('category_slug',),
      'system_configs':('key',),'commission_rules':('rule_code',)}
TABLES=(
 'users','vendors','categories','category_safety_rules','system_configs','commission_rules',
 'services','service_options','service_images','service_safety_documents','vendor_documents',
 'service_slots','service_slot_units','service_slot_options','service_operating_schedules','service_operating_schedule_slots',
 'bookings','booking_items','booking_item_allocations','master_orders','sub_orders','discount_codes','discount_redemptions',
 'payments','refunds','invoices','settlements','settlement_line_items','payout_requests','reviews','notifications',
 'flash_sale_campaigns','flash_sales','flash_sale_hold_requests','flash_sale_allocations',
)
ASSET_FIELDS={'vendor_documents':'file_url','service_safety_documents':'file_url'}
GROUPS=('catalog','commerce','settlement','experience')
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

def require(ok,message):
    if not ok:
        raise ValueError(message)

def lit(value):
    return "'"+value.replace("'","''")+"'"

def as_json(value):
    return lit(json.dumps(value,ensure_ascii=False,separators=(',',':')))+'::jsonb'

def verify_files():
    assets={}
    for line in (ROOT/'MANIFEST.sha256').read_text(encoding='ascii').splitlines():
        digest,name=line.split(None,1)
        src=ROOT/name.strip()
        require(src.resolve().is_relative_to(ROOT),'Invalid manifest path')
        require(hashlib.sha256(src.read_bytes()).hexdigest()==digest,f'Manifest mismatch: {name}')
        assets[name.strip()]=digest
    required={p.relative_to(ROOT).as_posix() for folder in ('data','media') for p in (ROOT/folder).rglob('*') if p.is_file()}
    require(set(assets)==required,'Unexpected or missing fixture file')
    return assets

def load():
    verify_files()
    meta=json.loads((ROOT/'data/profile.json').read_text(encoding='utf8'))
    rows={}
    for group in GROUPS:
        part=json.loads((ROOT/f'data/{group}.json').read_text(encoding='utf8'))
        require(not rows.keys()&part.keys(),'Table repeated in fixture')
        rows.update(part)
    require(set(rows)==set(TABLES),'Unexpected table list')
    require(all(len(rows[k])==n for k,n in COUNTS.items()),'Unexpected core counts')
    for table,field in ASSET_FIELDS.items():
        require(all(row[field] is None for row in rows[table]),
                'Private document URL in public fixture')
    require(all(user['email'].endswith('@danasea.example') for user in rows['users']), 'Unexpected email domain')
    require(all('password_hash' not in user for user in rows['users']),'Unexpected credentials')
    require(all(len(rows[k])==v for k,v in meta['row_counts'].items()),'Row count mismatch')
    for table,records in rows.items():
        digest=hashlib.sha256(json.dumps(records,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
        require(digest==meta['source_checksums'][table],'Source checksum mismatch: '+table)
    return meta,rows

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

def wrapped(meta,rows,db,apply,hashes):
    shape,setup=temp_tables(rows)
    preflight=[]
    equal=[]
    inserts=[]
    password_rows=[]
    flash_guard='flash_sale_allocation_guard'
    for table in TABLES:
        keys,cols=shape[table]
        scope=''
        if table in EXTRA:
            scope=' WHERE id NOT IN ('+','.join(lit(key) for key in EXTRA[table])+')'
            listed=','.join(lit(key) for key in EXTRA[table])
            preflight.append(f"IF (SELECT count(*) FROM public.{table} WHERE id IN ({listed}))<>{len(EXTRA[table])} THEN RAISE EXCEPTION 'Missing main baseline {table}'; END IF;")
        same=(f'NOT EXISTS ((SELECT {cols} FROM public.{table}{scope} EXCEPT ALL SELECT {cols} FROM fixture_{table}) '
              f'UNION ALL (SELECT {cols} FROM fixture_{table} EXCEPT ALL SELECT {cols} FROM public.{table}{scope}))')
        equal.append(same)
        if table in SEED:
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
            join=' AND '.join(f't."{k}"=f."{k}"' for k in natural)
            sets=','.join(f'"{k}"=f."{k}"' for k in keys if k not in natural)
            inserts.append(f'UPDATE public.{table} t SET {sets} FROM fixture_{table} f WHERE {join};')
            inserts.append(f'INSERT INTO public.{table} ({cols}) SELECT {cols} FROM fixture_{table} f WHERE NOT EXISTS (SELECT 1 FROM public.{table} t WHERE {join});')
        else:
            preflight.append(f"IF EXISTS(SELECT 1 FROM public.{table}{scope}) THEN RAISE EXCEPTION 'Non-empty {table}'; END IF;")
            if table=='flash_sale_allocations':
                # Only for a clean fixture DB. The write guard tests today's clock, not the event clock.
                inserts.append(f'ALTER TABLE public.flash_sale_allocations DISABLE TRIGGER {flash_guard};')
            inserts.append(f'INSERT INTO public.{table} ({cols}) SELECT {cols} FROM fixture_{table};')
            if table=='flash_sale_allocations':
                inserts.append('SET CONSTRAINTS ALL IMMEDIATE;')
                inserts.append(f'ALTER TABLE public.flash_sale_allocations ENABLE TRIGGER {flash_guard};')
    inserts.append("UPDATE public.users SET password_hash=NULL WHERE id IN (SELECT id FROM fixture_users);")
    password_rows=[dict(id=key,password_hash=value) for key,value in hashes.items()]
    inserts.append(f"""UPDATE public.users u SET password_hash=r.password_hash
      FROM jsonb_to_recordset({as_json(password_rows)}) AS r(id uuid,password_hash text)
      WHERE u.id=r.id;""")
    same=' AND '.join(equal)
    checks=[]
    for table in TABLES:
        keys,cols=shape[table]
        checks.append(f"IF (SELECT count(*) FROM public.{table})<>{len(rows[table])} THEN RAISE EXCEPTION 'Unexpected count: {table}'; END IF;")

    return rf"""
\set VERBOSITY terse
BEGIN;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout='10s';
LOCK TABLE {','.join('public.'+t for t in TABLES)} IN SHARE ROW EXCLUSIVE MODE;
DO $guard$ BEGIN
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
CREATE TEMP TABLE fixture_result(mode text) ON COMMIT DROP;
DO $import$ BEGIN
 IF {same} THEN
   INSERT INTO fixture_result VALUES ('unchanged');
 ELSE
   {' '.join(preflight)}
   {' '.join(inserts)}
   INSERT INTO fixture_result VALUES ('imported');
 END IF;
 IF NOT ({same}) THEN RAISE EXCEPTION 'Stored fixture differs from expected rows'; END IF;
 {' '.join(checks)}
END $import$;
SET CONSTRAINTS ALL IMMEDIATE;
{HISTORICAL_CHECKS}
DO $reconcile$ BEGIN
 IF ({REPORT_SQL}) IS DISTINCT FROM {as_json(meta['report'])} THEN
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
      OR (r.customer_id,r.vendor_id,r.service_id) IS DISTINCT FROM (m.customer_id,s.vendor_id,s.service_id)
 ) THEN RAISE EXCEPTION 'Invalid review relationship'; END IF;
 IF EXISTS (SELECT 1 FROM sub_orders s JOIN master_orders m ON m.id=s.master_order_id
            WHERE s.status='CANCELLED' AND m.payment_status='UNPAID' AND s.cancellation_reason IS NULL)
 THEN RAISE NOTICE 'Historical cancellation data retained as in source'; END IF;
END $history$;
"""

def password_hashes(rows,password):
    import bcrypt
    return {u['id']:bcrypt.hashpw(password,bcrypt.gensalt(rounds=10,prefix=b'2a')).decode('ascii')
            for u in rows['users'] if u['email'].endswith('@danasea.example')}

def command(args):
    if args.docker_container:
        inspected=subprocess.check_output(['docker','inspect',args.docker_container])
        box=json.loads(inspected)[0]
        require(box['HostConfig']['NetworkMode']=='none' and not box['HostConfig']['PortBindings'],
                'Docker import requires a PostgreSQL container with network=none and no published ports')
        prefix=['docker','exec','-i',args.docker_container]
    else:
        prefix=[]
    return [*prefix,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U',args.user,'-d',args.db]

def run():
    import os
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db',required=True)
    parser.add_argument('--user',required=True)
    parser.add_argument('--docker-container')

    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    require(bool(re.fullmatch(r'danasea_q4_fixture_[a-z0-9_]+',args.db)),'Use an isolated danasea_q4_fixture_* database')
    password=os.environ.get('DEMO_USER_PASSWORD','').encode('utf8')
    require(not password or 12<=len(password)<=72,'Set DEMO_USER_PASSWORD (12–72 UTF-8 bytes)')
    meta,rows=load()
    hashes=password_hashes(rows,password) if password else {}
    require(len(hashes) in (0,38),'Unexpected password account count')
    sql=wrapped(meta,rows,args.db,args.apply,hashes)
    result=subprocess.run(command(args),input=sql.encode('utf8'),capture_output=True)
    if result.returncode:
        # Terse psql diagnostics omit the input statement and its transient BCrypt values.
        message=result.stderr.decode('utf8',errors='replace')
        raise RuntimeError(message.splitlines()[0] if message else 'PostgreSQL import failed')
    report=json.loads(result.stdout.decode('utf8'))
    print(json.dumps(dict(report,committed=args.apply),ensure_ascii=False,indent=2))

if __name__=='__main__':
    run()
