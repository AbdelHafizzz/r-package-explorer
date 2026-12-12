-- Durable Phase 2 model requests and provider usage; no external model calls occur here.
CREATE TABLE IF NOT EXISTS phase2_requests (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('index_page','extract_chunk','embed_chunk','embed_query','answer')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed')),
  payload jsonb NOT NULL,
  result jsonb,
  error text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  idempotency_key char(64) NOT NULL UNIQUE CHECK (idempotency_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'succeeded') = (result IS NOT NULL)),
  CHECK (status <> 'failed' OR error IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS phase2_requests_status_created ON phase2_requests(status,created_at);
CREATE INDEX IF NOT EXISTS phase2_requests_kind_status ON phase2_requests(kind,status);

CREATE TABLE IF NOT EXISTS phase2_model_usage (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES phase2_requests(id) ON DELETE CASCADE,
  provider text NOT NULL,
  model text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('embedding','generation')),
  input_tokens integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
  cost_usd numeric(14,8) CHECK (cost_usd IS NULL OR cost_usd >= 0),
  cost_basis text NOT NULL CHECK (cost_basis IN ('provider_reported','configured_rate','local_zero_api_cost','unknown')),
  duration_ms integer NOT NULL CHECK (duration_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS phase2_model_usage_request ON phase2_model_usage(request_id);

CREATE TABLE IF NOT EXISTS document_repairs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  page_id bigint NOT NULL REFERENCES pages(id),
  source_version integer NOT NULL,
  result_version integer,
  source_hash char(64) NOT NULL,
  result_hash char(64),
  repair_kind text NOT NULL CHECK (repair_kind IN ('metadata_backfill')),
  extractor_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('unchanged','appended','rejected','conflict')),
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'appended') = (result_version IS NOT NULL AND result_hash IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS document_repairs_page ON document_repairs(page_id,created_at DESC);
