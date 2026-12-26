ALTER TABLE public.settlement_line_items
    DROP CONSTRAINT chk_settlement_line_items_exclusion,
    ADD CONSTRAINT chk_settlement_line_items_exclusion CHECK (
        excluded_reason IS NULL OR excluded_reason IN (
            'NONE',
            'FULL_REFUND',
            'ACTIVE_DISPUTE',
            'DISPUTE_WINDOW_OPEN',
            'PENDING_REFUND',
            'ACTIVE_DISRUPTION',
            'NOT_ELIGIBLE'
        )
    );
