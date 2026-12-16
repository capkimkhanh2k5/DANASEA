CREATE TABLE IF NOT EXISTS ai_knowledge_corpus_syncs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    corpus_version VARCHAR(120) NOT NULL,
    manifest_sha256 VARCHAR(64) NOT NULL,
    source_origin VARCHAR(120) NOT NULL,
    document_count INTEGER NOT NULL,
    section_count INTEGER NOT NULL,
    status VARCHAR(32) NOT NULL,
    error_summary TEXT,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_corpus_syncs_synced_at
    ON ai_knowledge_corpus_syncs (synced_at DESC);

CREATE TABLE IF NOT EXISTS ai_knowledge_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doc_id VARCHAR(120) NOT NULL,
    locale VARCHAR(16) NOT NULL,
    audience VARCHAR(32) NOT NULL,
    owner_vendor_id UUID,
    required_permission VARCHAR(120),
    version VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    indexable BOOLEAN NOT NULL DEFAULT FALSE,
    title TEXT NOT NULL,
    canonical_url TEXT,
    source_path TEXT NOT NULL,
    content_sha256 VARCHAR(64) NOT NULL,
    effective_from TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    corpus_version VARCHAR(120) NOT NULL,
    body_markdown TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_ai_knowledge_doc_locale UNIQUE (doc_id, locale)
);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_documents_retrieval
    ON ai_knowledge_documents (audience, locale, status, indexable);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_documents_vendor
    ON ai_knowledge_documents (owner_vendor_id);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_documents_corpus_version
    ON ai_knowledge_documents (corpus_version);

CREATE TABLE IF NOT EXISTS ai_knowledge_sections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES ai_knowledge_documents(id) ON DELETE CASCADE,
    doc_id VARCHAR(120) NOT NULL,
    locale VARCHAR(16) NOT NULL,
    audience VARCHAR(32) NOT NULL,
    owner_vendor_id UUID,
    required_permission VARCHAR(120),
    section_id VARCHAR(120) NOT NULL,
    section_order INTEGER NOT NULL,
    section_title TEXT NOT NULL,
    content TEXT NOT NULL,
    normalized_title TEXT NOT NULL,
    normalized_content TEXT NOT NULL,
    search_vector tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('simple', coalesce(section_title, '') || ' ' || coalesce(normalized_title, '')), 'A') ||
        setweight(to_tsvector('simple', coalesce(content, '') || ' ' || coalesce(normalized_content, '')), 'B')
    ) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_ai_knowledge_section UNIQUE (document_id, section_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_sections_search_vector
    ON ai_knowledge_sections USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_sections_scope
    ON ai_knowledge_sections (audience, locale, owner_vendor_id);
