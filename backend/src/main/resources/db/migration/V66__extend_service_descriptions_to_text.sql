-- Extend services.description and services.description_en from VARCHAR(255) to TEXT
-- while preserving the V11 generated search_vector expression and GIN index.
DROP INDEX IF EXISTS idx_services_search_vector;
ALTER TABLE services DROP COLUMN IF EXISTS search_vector;

ALTER TABLE services
    ALTER COLUMN description TYPE TEXT,
    ALTER COLUMN description_en TYPE TEXT;

ALTER TABLE services ADD COLUMN search_vector tsvector
GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(name_en, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(description, '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(description_en, '')), 'B')
) STORED;

CREATE INDEX idx_services_search_vector ON services USING GIN(search_vector);
