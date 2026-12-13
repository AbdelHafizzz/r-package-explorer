ALTER TABLE phase2_rag_requests ADD COLUMN mode text NOT NULL DEFAULT 'rag' CHECK(mode IN ('rag','graph'));
ALTER TABLE phase2_rag_requests ADD COLUMN graph_signature text;
ALTER TABLE phase2_rag_requests ADD COLUMN subgraph jsonb;
