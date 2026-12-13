CREATE TABLE phase2_rag_requests (
  id uuid PRIMARY KEY,
  owner_key text NOT NULL,
  idempotency_key char(64) UNIQUE,
  input_hash char(64) NOT NULL,
  kind text NOT NULL CHECK(kind IN ('search','ask')),
  question text NOT NULL,
  sites text[] NOT NULL,
  config_hash char(64) NOT NULL REFERENCES phase2_index_configs(hash),
  settings jsonb NOT NULL,
  generation_config jsonb NOT NULL,
  generation_digest text,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN
    ('queued','indexing_pending','embedding','generating','validating','succeeded','failed','stale')),
  corpus_signature text,
  embedding_request_id uuid REFERENCES phase2_requests(id),
  generation_request_id uuid REFERENCES phase2_requests(id),
  validation_request_id uuid REFERENCES phase2_requests(id),
  generation_attempts integer NOT NULL DEFAULT 0,
  workflow_attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  evidence jsonb NOT NULL DEFAULT '[]',
  draft jsonb,
  validation_errors jsonb NOT NULL DEFAULT '[]',
  result jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK((status='succeeded')=(result IS NOT NULL))
);
CREATE INDEX phase2_rag_pending ON phase2_rag_requests(updated_at)
  WHERE status NOT IN ('succeeded','failed','stale');
CREATE INDEX phase2_chunks_simple_fts ON phase2_chunks USING gin(to_tsvector('simple',content));
CREATE TABLE phase2_rag_steps (
  request_id uuid NOT NULL REFERENCES phase2_rag_requests(id) ON DELETE CASCADE,
  model_request_id uuid NOT NULL REFERENCES phase2_requests(id),
  stage text NOT NULL CHECK(stage IN ('embedding','generation','validation')),
  attempt integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(request_id,model_request_id)
);
