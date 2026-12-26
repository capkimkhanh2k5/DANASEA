-- Reconcile every order without exposing customer contact details.
WITH returned AS (
 SELECT payment_id, sum(amount) AS refunded
 FROM refunds WHERE status='PROCESSED' GROUP BY payment_id
)
SELECT m.id, m.order_code, m.payment_status, m.status,
       (u.role='CUSTOMER' AND b.customer_id=m.customer_id AND m.contact_name=u.full_name
        AND m.contact_phone=u.phone AND m.contact_email=u.email) IS TRUE AS contact_matches,
       p.id AS payment_id, coalesce(p.amount,0) AS captured_vnd, coalesce(r.refunded,0) AS refunded_vnd,
       coalesce(p.amount,0)-coalesce(r.refunded,0) AS net_vnd,
       i.id AS invoice_id, i.invoice_number, i.issued_at, i.pdf_url IS NOT NULL AS has_pdf_url,
       CASE WHEN i.invoice_number ~ '^SYNTHETIC-INV-[A-F0-9]{8}-' THEN 'DEMO_CAPTURE'
            WHEN i.id IS NOT NULL THEN 'SOURCE' END AS invoice_origin,
       CASE WHEN p.id IS NULL AND i.id IS NULL AND m.payment_status='UNPAID' THEN 'NO_CAPTURE'
            WHEN m.status='CANCELLED' AND i.id IS NULL AND r.refunded=p.amount THEN 'CANCELLED_FULL_REFUND'
            WHEN m.status='CANCELLED' AND i.id IS NULL AND p.id IS NOT NULL AND r.refunded IS NULL
                 THEN 'CANCELLED_NO_REFUND'
            WHEN i.id IS NOT NULL AND p.amount=m.total_amount AND m.payment_status='PAID'
                 AND r.refunded BETWEEN 1 AND p.amount-1 THEN 'PARTIAL_REFUND'
            WHEN i.id IS NOT NULL AND p.amount=m.total_amount AND m.payment_status='PAID'
                 AND r.refunded IS NULL THEN 'PAID'
            ELSE 'INVALID' END AS state
FROM master_orders m LEFT JOIN users u ON u.id=m.customer_id
LEFT JOIN bookings b ON b.id=m.booking_id
LEFT JOIN payments p ON p.master_order_id=m.id AND p.is_canonical AND p.paid_at IS NOT NULL
LEFT JOIN returned r ON r.payment_id=p.id
LEFT JOIN invoices i ON i.master_order_id=m.id
ORDER BY m.order_code;
