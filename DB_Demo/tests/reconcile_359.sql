-- PR 359. Read only. For baseline replay use an isolated session with pg_temp fixture tables.
WITH verified AS (
 SELECT r.* FROM reviews r JOIN sub_orders s ON s.id=r.sub_order_id
 JOIN master_orders m ON m.id=s.master_order_id
 WHERE (r.customer_id,r.service_id,r.vendor_id)=(m.customer_id,s.service_id,s.vendor_id)
 AND s.status='COMPLETED' AND r.created_at>=greatest(s.created_at,s.checked_in_at)
), rated AS (
 SELECT 'service' kind,c.id,c.rating_count,c.avg_rating,count(v.id) n,coalesce(round(avg(v.rating),2),0) avg
 FROM services c LEFT JOIN verified v ON v.service_id=c.id AND v.is_visible GROUP BY 1,2,3,4
 UNION ALL
 SELECT 'vendor',c.id,c.rating_count,c.rating_avg,count(v.id),coalesce(round(avg(v.rating),2),0)
 FROM vendors c LEFT JOIN verified v ON v.vendor_id=c.id AND v.is_visible GROUP BY 1,2,3,4
), holds AS (
 SELECT b.status, i.id,i.slot_id,coalesce((SELECT sum(allocated_seats) FROM booking_item_allocations a
 WHERE a.booking_item_id=i.id),i.quantity) qty FROM booking_items i JOIN bookings b ON b.id=i.booking_id
 WHERE NOT i.capacity_released
), rates AS (
 SELECT s.id,s.commission_rate,coalesce((SELECT c.commission_rate FROM commission_rules c
 WHERE c.is_active AND ((c.target_type='ONBOARDING' AND v.verification_status='APPROVED'
 AND s.created_at<coalesce(v.verified_at,v.created_at)+make_interval(days=>coalesce(c.duration_days,90)))
 OR (c.target_type='CATEGORY' AND c.category_id=t.category_id)) ORDER BY c.priority DESC LIMIT 1),
 (SELECT value::numeric/100 FROM system_configs WHERE key='PLATFORM_COMMISSION_RATE')) expected
 FROM sub_orders s JOIN vendors v ON v.id=s.vendor_id JOIN services t ON t.id=s.service_id
), lines AS (
 SELECT l.*,s.vendor_id,s.status AS period_status,o.vendor_id AS owner FROM settlement_line_items l
 JOIN settlements s ON s.id=l.settlement_id JOIN sub_orders o ON o.id=l.sub_order_id
), usage_counts AS (
 SELECT d.discount_code_id,d.customer_id,count(*) n,c.max_uses_per_user cap
 FROM discount_redemptions d JOIN discount_codes c ON c.id=d.discount_code_id GROUP BY 1,2,4
)
SELECT jsonb_build_object(
 'reviews',(SELECT count(*) FROM reviews),
 'verified',(SELECT count(*) FROM verified),
 'ratingMismatch',(SELECT count(*) FROM rated WHERE (n,avg) IS DISTINCT FROM (rating_count,avg_rating)),
 'notificationMismatch',(SELECT count(*) FROM notifications n LEFT JOIN master_orders m ON m.id=n.related_entity_id
 WHERE n.related_entity_type='ORDER' AND n.user_id IS DISTINCT FROM m.customer_id),
 'unassignedEquipment',(SELECT count(*) FROM vendor_equipment e WHERE NOT EXISTS (SELECT 1 FROM service_slot_units u WHERE u.equipment_id=e.id)),
 'unassignedUnits',(SELECT count(*) FROM service_slot_units WHERE equipment_id IS NULL),
 'maintenanceMismatch',(SELECT count(*) FROM equipment_maintenance m WHERE affected_slots<>(SELECT count(DISTINCT s.id)
 FROM service_slot_units u JOIN service_slots s ON s.id=u.slot_id WHERE u.equipment_id=m.equipment_id
 AND s.date+s.start_time<m.ends_at AND s.date+s.end_time>m.starts_at)),
 'notCanonical',(SELECT count(*) FROM payments WHERE paid_at IS NOT NULL AND NOT is_canonical),
 'captured',(SELECT sum(amount) FROM payments WHERE paid_at IS NOT NULL),
 'canonical',(SELECT sum(amount) FROM payments WHERE paid_at IS NOT NULL AND is_canonical),
 'refund',(SELECT sum(amount) FROM refunds WHERE status='PROCESSED'),
 'commissionMismatch',(SELECT count(*) FROM rates WHERE commission_rate<>expected),
 'lineCount',(SELECT count(*) FROM lines),
 'lineErrors',(SELECT count(*) FROM lines WHERE owner<>vendor_id OR gross_amount-commission_amount<>net_amount
 OR round(gross_amount*commission_rate,2)<>commission_amount),
 'disputedHistorical',(SELECT sum(net_amount) FROM lines l JOIN disputes d ON d.sub_order_id=l.sub_order_id
 WHERE d.status IN ('OPEN','UNDER_REVIEW') AND l.excluded_reason IS NULL),
 'heldByConstraint',(SELECT count(*) FROM pg_constraint WHERE conrelid='payout_requests'::regclass AND conname='demo_pending_settlement_correction' AND convalidated),
 'incompleteSettlement',(SELECT count(*) FROM sub_orders s WHERE s.status IN ('COMPLETED','PARTIALLY_REFUNDED')
 AND NOT EXISTS(SELECT 1 FROM lines l WHERE l.sub_order_id=s.id)),
 'overlaps',(SELECT count(*) FROM settlements a JOIN settlements b ON a.id<b.id AND a.vendor_id=b.vendor_id
 AND a.period_start<=b.period_end AND a.period_end>=b.period_start),
 'doublePaid',(SELECT count(*)-count(DISTINCT sub_order_id) FROM lines WHERE excluded_reason IS NULL),
 'periodMismatch',(SELECT count(*) FROM settlements s WHERE (s.gross_amount,s.commission_amount,
 s.net_payable_amount-coalesce(s.safety_rebate_amount,0)+coalesce(s.vendor_fault_compensation_deducted_amount,0))
 <> (SELECT coalesce(sum(gross_amount),0),coalesce(sum(commission_amount),0),coalesce(sum(net_amount),0)
 FROM lines WHERE settlement_id=s.id AND excluded_reason IS NULL)),
 'settlementNet',(SELECT sum(net_payable_amount) FROM settlements),
 'historicalVoucherOverruns',(SELECT count(*) FROM usage_counts WHERE n>cap),
 'customerLimitRemaining',(SELECT sum(greatest(0,cap-n)) FROM usage_counts WHERE n>cap),
 'partialReleased',(SELECT count(*) FROM sub_orders s JOIN booking_items i ON i.id=s.booking_item_id
 WHERE s.status='PARTIALLY_REFUNDED' AND i.capacity_released),
 'pendingSeats',(SELECT sum(qty) FROM holds WHERE status='PENDING_PAYMENT'),
 'slotMismatch',(SELECT count(*) FROM service_slots t WHERE t.booked_count<>(SELECT coalesce(sum(qty),0)
 FROM holds h WHERE h.slot_id=t.id AND h.status IN ('CONFIRMED','COMPLETED'))),
 'paidPending',(SELECT count(*) FROM sub_orders s JOIN master_orders m ON m.id=s.master_order_id WHERE s.status='PENDING' AND m.status='PAID'),
 'unclassifiedCancelled',(SELECT count(*) FROM sub_orders WHERE status IN ('REFUNDED','CANCELLED') AND cancellation_reason IS NULL),
 'redeemed',(SELECT count(*) FROM checkin_tokens WHERE used_at IS NOT NULL),
 'checkinMismatch',(SELECT count(*) FROM checkin_tokens t JOIN sub_orders o ON o.id=t.sub_order_id
 JOIN vendors v ON v.id=o.vendor_id WHERE t.used_at IS DISTINCT FROM o.checked_in_at
 OR (t.used_at IS NOT NULL AND (v.user_id IS DISTINCT FROM t.used_by_vendor_staff_id
 OR t.used_at NOT BETWEEN t.created_at AND t.expires_at))),
 'missingCompletedCheckin',(SELECT count(*) FROM sub_orders s WHERE status='COMPLETED'
 AND NOT EXISTS (SELECT 1 FROM checkin_tokens q WHERE q.sub_order_id=s.id AND q.used_at IS NOT NULL)),
 'invoices',(SELECT count(*) FROM invoices),'checkins',(SELECT count(*) FROM checkin_tokens),
 'missingContact',(SELECT count(*) FROM master_orders WHERE contact_phone IS NULL OR contact_name IS NULL OR contact_email IS NULL),
 'users',(SELECT count(*) FROM users),'masters',(SELECT count(*) FROM master_orders),'subs',(SELECT count(*) FROM sub_orders),
 'payouts',(SELECT count(*) FROM payout_requests),'settlements',(SELECT count(*) FROM settlements)
);
