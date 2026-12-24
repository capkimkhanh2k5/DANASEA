ALTER TABLE master_orders
    ADD COLUMN contact_name VARCHAR(150),
    ADD COLUMN contact_phone VARCHAR(30),
    ADD COLUMN contact_email VARCHAR(254),
    ADD COLUMN customer_notes TEXT;
