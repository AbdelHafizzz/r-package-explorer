ALTER TABLE page_fetches ADD COLUMN IF NOT EXISTS rendered_html text;
CREATE TABLE IF NOT EXISTS runs (
 id uuid PRIMARY KEY, site text NOT NULL, mode text NOT NULL CHECK(mode IN ('full','incremental')),
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, max_pages integer NOT NULL, max_depth integer NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_run ON runs(site) WHERE finished_at IS NULL;
CREATE TABLE IF NOT EXISTS frontier (
 run_id uuid REFERENCES runs, url text, depth integer NOT NULL, job_id uuid UNIQUE NOT NULL,
 state text NOT NULL DEFAULT 'queued', attempts integer NOT NULL DEFAULT 0, error text,
 PRIMARY KEY(run_id,url)
);
CREATE TABLE IF NOT EXISTS hosts (host text PRIMARY KEY, next_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS robots_cache (origin text PRIMARY KEY, rules text NOT NULL, expires timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS workers (id text PRIMARY KEY, seen timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS pages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, url text UNIQUE NOT NULL, site text NOT NULL,
 removed boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 0, hash text,
 etag text, modified text, latest_fetch bigint REFERENCES page_fetches, checked timestamptz NOT NULL DEFAULT now(),
 search_text text NOT NULL DEFAULT '', search_vector tsvector
);
CREATE INDEX IF NOT EXISTS pages_fts ON pages USING gin(search_vector);
CREATE TABLE IF NOT EXISTS versions (
 page_id bigint REFERENCES pages, version integer NOT NULL, raw_id bigint REFERENCES page_fetches,
 title text NOT NULL, blocks jsonb NOT NULL, fields jsonb NOT NULL, links jsonb NOT NULL,
 hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(page_id,version)
);
CREATE TABLE IF NOT EXISTS sessions(token_hash text PRIMARY KEY, role text NOT NULL, expires timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS dead_jobs(id uuid PRIMARY KEY, run_id uuid REFERENCES runs,url text NOT NULL, attempts integer NOT NULL,error text NOT NULL,retried_at timestamptz);
ALTER TABLE versions ADD CONSTRAINT version_payload_valid CHECK (
 version > 0 AND length(trim(title)) > 0 AND length(hash) = 64
 AND jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks) > 0
 AND jsonb_typeof(fields) = 'object' AND jsonb_typeof(links) = 'array'
);
