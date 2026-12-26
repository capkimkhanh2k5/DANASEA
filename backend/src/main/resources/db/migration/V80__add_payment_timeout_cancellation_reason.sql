ALTER TABLE refunds DROP CONSTRAINT IF EXISTS chk_refunds_reason;
ALTER TABLE refunds ADD CONSTRAINT chk_refunds_reason CHECK (reason IN (
    'CUSTOMER_REQUEST', 'CUSTOMER_CANCEL', 'WEATHER', 'VENDOR_FAULT',
    'SYSTEM_FAULT', 'ADMIN_OVERRIDE', 'DISPUTE', 'COMPENSATION', 'PAYMENT_TIMEOUT'
));

UPDATE sub_orders
SET cancellation_reason = 'PAYMENT_TIMEOUT'
WHERE status = 'CANCELLED'
  AND cancellation_reason IS NULL
  AND EXISTS (
      SELECT 1
      FROM master_orders m
      WHERE m.id = sub_orders.master_order_id
        AND m.payment_status = 'UNPAID'
  );
