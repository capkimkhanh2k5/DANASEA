"""Merged Legacy and Q4 snapshot for a fresh, isolated PostgreSQL database."""
import os
from q4_profile import SEED_HASHES, seed_query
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

def digest(rows):
    data = json.dumps(rows, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    return hashlib.sha256(data.encode()).hexdigest()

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
    email = os.environ.get('DEMO_DANABEACH_EMAIL','')
    require(re.fullmatch(r'[a-zA-Z0-9._+-]+@gmail[.]com',email), 'Set DEMO_DANABEACH_EMAIL')
    for records in rows.values():
        for row in records:
            for k,v in row.items():
                if isinstance(v,str) and '${DEMO_DANABEACH_EMAIL}' in v:
                    row[k]=v.replace('${DEMO_DANABEACH_EMAIL}',email)
    identities=sorted([[r[k] for k in ('id','role','email','full_name')] for r in rows['users']])
    require(digest(identities)==meta['identity_sha256'], 'Unexpected account identities')
    require(len(meta['showcase'])==435 and len(rows['reviews'])==601,'Review count')
    subs={r['id'] for r in rows['sub_orders']}
    require(sorted([[r['id'],r['sub_order_id']]for r in rows['reviews'] if r['sub_order_id'] not in subs])==meta['showcase'],'Unexpected orphan review')
    return meta,rows

FINANCE = """
 (SELECT sum(total_amount) FROM master_orders)=441932500 AND
 (SELECT sum(amount) FROM payments WHERE paid_at IS NOT NULL AND is_canonical)=408602500 AND
 (SELECT sum(amount) FROM refunds WHERE status='PROCESSED')=28175000 AND
 (SELECT sum(net_payable_amount) FROM settlements)=324029000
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

def wrapped(meta,rows,db,apply,hashes):
    shape,setup=temp_tables(rows)
    preflight=[]
    equal=[]
    inserts=[]
    flash_guard='flash_sale_allocation_guard'
    for table in TABLES:
        keys,cols=shape[table]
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
            join=' AND '.join(f't."{k}"=f."{k}"' for k in natural)
            sets=','.join(f'"{k}"=f."{k}"' for k in keys if k not in natural)
            inserts.append(f'UPDATE public.{table} t SET {sets} FROM fixture_{table} f WHERE {join};')
            inserts.append(f'INSERT INTO public.{table} ({cols}) SELECT {cols} FROM fixture_{table} f WHERE NOT EXISTS (SELECT 1 FROM public.{table} t WHERE {join});')
        else:
            preflight.append(f"IF EXISTS(SELECT 1 FROM public.{table}) THEN RAISE EXCEPTION 'Non-empty {table}'; END IF;")
            if table=='flash_sale_allocations':
                # Only for a clean fixture DB. The write guard tests today's clock, not the event clock.
                inserts.append(f'ALTER TABLE public.flash_sale_allocations DISABLE TRIGGER {flash_guard};')
            if table == 'checkin_tokens':
                # Preserve historical check-ins without restoring usable ticket material.
                inserts.append(f"""INSERT INTO public.checkin_tokens ({cols},qr_token_hash)
                    SELECT {cols},encode(sha256(uuid_send(gen_random_uuid())),'hex')
                    FROM fixture_checkin_tokens;""")
            else:
                inserts.append(f'INSERT INTO public.{table} ({cols}) SELECT {cols} FROM fixture_{table};')
            if table=='flash_sale_allocations':
                inserts.append('SET CONSTRAINTS ALL IMMEDIATE;')
                inserts.append(f'ALTER TABLE public.flash_sale_allocations ENABLE TRIGGER {flash_guard};')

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
LOCK TABLE {','.join('public.'+t for t in TABLES)} IN SHARE ROW EXCLUSIVE MODE;
DO $guard$ BEGIN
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
CREATE TEMP TABLE approved_showcase ON COMMIT DROP AS
 SELECT x->>0 AS review, x->>1 AS parent FROM jsonb_array_elements({as_json(meta['showcase'])}) x;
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
    LEFT JOIN pg_temp.approved_showcase w ON w.review=r.id::text AND w.parent=r.sub_order_id::text
    WHERE (w.review IS NULL AND (s.id IS NULL OR m.id IS NULL OR s.status<>'COMPLETED'
      OR (r.customer_id,r.vendor_id,r.service_id) IS DISTINCT FROM (m.customer_id,s.vendor_id,s.service_id))) OR (w.review IS NOT NULL AND s.id IS NOT NULL)
 ) THEN RAISE EXCEPTION 'Invalid review relationship'; END IF;
 IF (SELECT count(*) FROM reviews r LEFT JOIN sub_orders s ON r.sub_order_id=s.id WHERE s.id IS NULL)<>435
 OR (SELECT count(*) FROM settlement_line_items WHERE excluded_reason='DISPUTE_WINDOW_OPEN')<>67
 OR EXISTS(SELECT 1 FROM booking_items b LEFT JOIN service_slots t ON t.id=b.slot_id
     WHERE t.id IS NULL OR (t.date,t.start_time,t.service_id) IS DISTINCT FROM (b.booking_date,b.booking_time,b.service_id))
 OR EXISTS(SELECT 1 FROM service_slots WHERE booked_count>capacity OR booked_count<0)
 OR EXISTS(SELECT 1 FROM service_slot_units WHERE booked_count>capacity OR booked_count<0)
 OR EXISTS(SELECT 1 FROM discount_codes c WHERE c.used_count<>(select count(*) from discount_redemptions d where d.discount_code_id=c.id))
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
      FROM booking_item_allocations a JOIN booking_items b ON b.id=a.booking_item_id JOIN bookings g ON g.id=b.booking_id
      JOIN sub_orders o ON o.booking_item_id=b.id WHERE o.status IN ('CONFIRMED','COMPLETED','CHECKED_IN','IN_PROGRESS')
      AND g.status IN ('CONFIRMED','COMPLETED') AND u.slot_id=a.slot_id AND u.unit_number=a.unit_number AND NOT b.capacity_released))
 OR EXISTS (SELECT 1 FROM service_slots s WHERE s.inventory_type='SHARED_CAPACITY_UNITS' AND booked_count<>
      (SELECT coalesce(sum(booked_count),0) FROM service_slot_units WHERE slot_id=s.id))
 OR (SELECT count(*) FROM users WHERE email LIKE '%@danasea.com' AND password_hash IS NOT NULL)<>34
 THEN RAISE EXCEPTION 'Invalid ownership, schedules, inventory or financial relationships'; END IF;

 IF EXISTS (SELECT 1 FROM sub_orders s JOIN master_orders m ON m.id=s.master_order_id
            WHERE s.status='CANCELLED' AND m.payment_status='UNPAID' AND s.cancellation_reason IS NULL)
 THEN RAISE NOTICE 'Historical cancellation data retained as in source'; END IF;
END $history$;
"""

def password_hashes(rows,password):
    import bcrypt
    return {u['id']:bcrypt.hashpw(password,bcrypt.gensalt(rounds=10,prefix=b'2a')).decode('ascii')
            for u in rows['users'] if u['email'].endswith('@danasea.com')}

def run(args):
    require(not (args.replace or args.cleanup or args.validate_only or args.demo_password_stdin or args.db_password_stdin),
            'Use --unified --dry-run or --unified --apply with environment credentials')
    require(re.fullmatch(r'danasea_unified_[a-z0-9_]+', args.database), 'Expected isolated danasea_unified_* database')
    require(not args.apply or args.confirm_backup, 'Back up the demo DB then pass --confirm-backup')
    require(not args.backup_file, 'Unified mode only supports --confirm-backup on a fresh demo DB')
    meta,rows=load()
    pw=os.environ.get('DEMO_USER_PASSWORD','').encode()
    require(12<=len(pw)<=72, 'DEMO_USER_PASSWORD must be 12 to 72 UTF-8 bytes')
    hashes=password_hashes(rows,pw)
    require(len(hashes)==34,'Expected 34 password accounts')
    sql=wrapped(meta,rows,args.database,args.apply,hashes)
    cmd=['psql','-X','-w','-qAt','-v','ON_ERROR_STOP=1','-U',args.user,'-d',args.database]
    if args.docker_container:
        require(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*',args.docker_container),'Invalid container')
        cmd=['docker','exec','-i',args.docker_container,*cmd]
    else:
        cmd.extend(['-h',args.host,'-p',str(args.port)])
    env={k:v for k,v in os.environ.items() if not k.startswith('DEMO_')}
    proc=subprocess.run(cmd,input=sql.encode(),capture_output=True,env=env)
    if proc.returncode:
        msg=proc.stderr.decode(errors='replace')
        err=re.search(r'ERROR: +([^\n]+)',msg)
        raise ValueError('Import failed: '+(err[1][:140] if err else 'check connection and permissions'))
    result=json.loads(proc.stdout)
    result['reviewParents']={'valid':len(rows['reviews'])-len(meta['showcase']),'showcase':len(meta['showcase'])}
    result['adjustments']={'departures':len(meta['departures']), 'kajin':meta['kajin'],
        'historicVoucherExceptions':len(meta['historic_limit_exceptions']),
        'suppressedGenerated':len(meta['suppressed_empty_generated'])}
    result.update(transaction='COMMITTED' if args.apply else 'ROLLED_BACK',rows=sum(map(len,rows.values())),tables=len(rows))
    print(json.dumps(result,ensure_ascii=False,indent=2))
