ALTER TABLE service_slots ADD COLUMN weather_cancelled boolean NOT NULL DEFAULT false;

UPDATE service_slots slot
SET status = 'CANCELLED', weather_cancelled = true
WHERE slot.status = 'CLOSED'
  AND EXISTS (
    SELECT 1
    FROM safety_rule_evaluations evaluation
    WHERE evaluation.slot_id = slot.id
      AND evaluation.status IN ('RESOLVED_CANCEL_AND_REFUND', 'AUTO_CANCELLED_FOR_SAFETY')
  );
