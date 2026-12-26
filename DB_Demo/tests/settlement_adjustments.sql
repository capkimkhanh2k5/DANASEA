-- PostgreSQL 17, read-only, for the frozen Unified snapshot only.
-- A proposed difference is neither a posted entry nor permission to pay.
WITH closed AS (
 SELECT l.id AS line_id, z.settlement_code, z.status AS period_status, z.id AS settlement_id,
        s.sub_order_code, l.net_amount AS original_net, l.gross_amount, l.refund_amount,
        l.commission_rate AS booked_rate, s.commission_rate AS reviewed_rate,
        t.date AS service_date, (z.generated_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS generated_on,
        t.date + 8 AS first_eligible_date,
        (SELECT string_agg(d.dispute_code, ',' ORDER BY d.id)
         FROM disputes d WHERE d.sub_order_id=s.id AND d.status IN ('OPEN','UNDER_REVIEW')) AS dispute,
        (SELECT string_agg(p.payout_code, ',' ORDER BY p.id) FROM payout_requests p
         WHERE p.settlement_id=z.id AND p.status IN ('APPROVED','PAID')) AS payout
 FROM settlement_line_items l
 JOIN settlements z ON z.id=l.settlement_id
 JOIN sub_orders s ON s.id=l.sub_order_id AND s.vendor_id=z.vendor_id
 JOIN service_slots t ON t.id=s.slot_id
 WHERE z.status IN ('FINALIZED','PAID') AND l.excluded_reason IS NULL
), early AS (
 SELECT *, CASE WHEN dispute IS NOT NULL THEN 0
                WHEN first_eligible_date > DATE '2026-12-26' THEN 0
                ELSE gross_amount-round(gross_amount*reviewed_rate,2) END AS eligible_at_cutoff
 FROM closed WHERE generated_on<first_eligible_date
)
SELECT *, gross_amount-round(gross_amount*reviewed_rate,2) AS net_before_dispute,
       original_net-eligible_at_cutoff AS proposed_withhold,
       CASE WHEN dispute IS NOT NULL THEN 'HOLD_PENDING_DISPUTE'
            WHEN first_eligible_date > DATE '2026-12-26' THEN 'WINDOW_OPEN'
            WHEN original_net<>eligible_at_cutoff THEN 'RATE_REVIEW'
            ELSE 'TIMING_ONLY' END AS decision
FROM early ORDER BY settlement_code, sub_order_code;
