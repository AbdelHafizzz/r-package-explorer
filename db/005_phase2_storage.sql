CREATE EXTENSION IF NOT EXISTS vector;

-- Composite references prevent a chunk from claiming a hash from another version.
ALTER TABLE versions ADD CONSTRAINT versions_identity UNIQUE(page_id,version,hash);
CREATE TABLE phase2_index_state (
  page_id bigint NOT NULL,
  document_version integer NOT NULL,
  document_hash text NOT NULL,
  config_hash char(64) NOT NULL CHECK (config_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','ready','failed','excluded')),
  error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(page_id,document_version,config_hash),
  FOREIGN KEY(page_id,document_version,document_hash) REFERENCES versions(page_id,version,hash)
);
CREATE TABLE phase2_chunks (
  id uuid PRIMARY KEY,
  page_id bigint NOT NULL,
  document_version integer NOT NULL,
  document_hash text NOT NULL,
  config_hash char(64) NOT NULL,
  ordinal integer NOT NULL CHECK(ordinal >= 0),
  content text NOT NULL CHECK(length(trim(content)) > 0),
  content_hash char(64) NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
  heading_path jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(heading_path)='array'),
  source_locator jsonb NOT NULL CHECK(jsonb_typeof(source_locator)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(page_id,document_version,config_hash,ordinal),
  FOREIGN KEY(page_id,document_version,document_hash) REFERENCES versions(page_id,version,hash),
  FOREIGN KEY(page_id,document_version,config_hash) REFERENCES phase2_index_state(page_id,document_version,config_hash)
);
CREATE INDEX phase2_chunks_version ON phase2_chunks(page_id,document_version);
CREATE INDEX phase2_chunks_fts ON phase2_chunks USING gin(to_tsvector('english',content));

CREATE TABLE phase2_embedding_models (
  key char(64) PRIMARY KEY CHECK(key ~ '^[0-9a-f]{64}$'),
  provider text NOT NULL,
  model text NOT NULL,
  digest text NOT NULL,
  dimensions integer NOT NULL CHECK(dimensions BETWEEN 1 AND 2000),
  preprocessing_version text NOT NULL,
  UNIQUE(key,dimensions),
  UNIQUE(provider,model,digest,preprocessing_version)
);
CREATE TABLE phase2_embedding_cache (
  model_key char(64) NOT NULL,
  input_hash char(64) NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
  dimensions integer NOT NULL,
  embedding vector NOT NULL,
  request_id uuid REFERENCES phase2_requests(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(model_key,input_hash),
  FOREIGN KEY(model_key,dimensions) REFERENCES phase2_embedding_models(key,dimensions),
  CHECK(vector_dims(embedding)=dimensions),
  CHECK(vector_norm(embedding)>0)
);
CREATE TABLE phase2_chunk_embeddings (
  chunk_id uuid NOT NULL REFERENCES phase2_chunks(id) ON DELETE CASCADE,
  model_key char(64) NOT NULL,
  input_hash char(64) NOT NULL,
  PRIMARY KEY(chunk_id,model_key),
  FOREIGN KEY(model_key,input_hash) REFERENCES phase2_embedding_cache(model_key,input_hash)
);

-- Join the current page at query time: a changed/removed page is hidden immediately.
CREATE VIEW phase2_current_chunks AS
 SELECT c.*,p.url AS source_url,p.site
 FROM phase2_chunks c JOIN pages p ON p.id=c.page_id
 JOIN phase2_index_state s ON (s.page_id,s.document_version,s.config_hash)=(c.page_id,c.document_version,c.config_hash)
 WHERE NOT p.removed AND p.version=c.document_version AND p.hash=c.document_hash AND s.status='ready';

CREATE TABLE phase2_graph_nodes (
  id uuid PRIMARY KEY,
  type text NOT NULL CHECK(type IN ('Package','Release','Person','License','Topic','Function')),
  canonical_key text NOT NULL CHECK(length(trim(canonical_key))>0),
  name text NOT NULL CHECK(length(trim(name))>0),
  props jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(props)='object'),
  ontology_version text NOT NULL,
  UNIQUE(ontology_version,type,canonical_key),
  UNIQUE(id,type)
);
CREATE TABLE phase2_graph_edges (
  id uuid PRIMARY KEY,
  type text NOT NULL CHECK(type IN ('DEPENDS_ON','SUGGESTS','HAS_RELEASE','AUTHORED_BY','MAINTAINED_BY','LICENSED_UNDER','COVERS','PROVIDES_FUNCTION')),
  source_id uuid NOT NULL,
  source_type text NOT NULL DEFAULT 'Package' CHECK(source_type='Package'),
  target_id uuid NOT NULL,
  target_type text NOT NULL,
  props jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(props)='object'),
  ontology_version text NOT NULL,
  FOREIGN KEY(source_id,source_type) REFERENCES phase2_graph_nodes(id,type),
  FOREIGN KEY(target_id,target_type) REFERENCES phase2_graph_nodes(id,type),
  UNIQUE(ontology_version,type,source_id,target_id,props),
  CHECK ((type IN ('DEPENDS_ON','SUGGESTS') AND target_type='Package') OR
    (type='HAS_RELEASE' AND target_type='Release') OR
    (type IN ('AUTHORED_BY','MAINTAINED_BY') AND target_type='Person') OR
    (type='LICENSED_UNDER' AND target_type='License') OR
    (type='COVERS' AND target_type='Topic') OR
    (type='PROVIDES_FUNCTION' AND target_type='Function'))
);
CREATE INDEX phase2_graph_edges_target ON phase2_graph_edges(target_id,type);
CREATE INDEX phase2_graph_edges_source ON phase2_graph_edges(source_id,type);
CREATE TABLE phase2_graph_evidence (
  id uuid PRIMARY KEY,
  node_id uuid REFERENCES phase2_graph_nodes(id) ON DELETE CASCADE,
  edge_id uuid REFERENCES phase2_graph_edges(id) ON DELETE CASCADE,
  chunk_id uuid NOT NULL REFERENCES phase2_chunks(id) ON DELETE CASCADE,
  span_start integer NOT NULL CHECK(span_start>=0),
  span_end integer NOT NULL CHECK(span_end>span_start),
  quote text NOT NULL,
  method text NOT NULL CHECK(method IN ('selector','llm')),
  config_hash char(64) NOT NULL CHECK(config_hash ~ '^[0-9a-f]{64}$'),
  ontology_version text NOT NULL,
  CHECK((node_id IS NULL) <> (edge_id IS NULL)),
  UNIQUE NULLS NOT DISTINCT(node_id,edge_id,chunk_id,span_start,span_end,config_hash)
);
CREATE INDEX phase2_graph_evidence_chunk ON phase2_graph_evidence(chunk_id);
CREATE FUNCTION phase2_check_evidence_span() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM phase2_chunks WHERE id=NEW.chunk_id
   AND NEW.span_end<=char_length(content)
   AND substring(content FROM NEW.span_start+1 FOR NEW.span_end-NEW.span_start)=NEW.quote) THEN
   RAISE EXCEPTION 'Evidence span must match chunk text (Unicode character offsets)';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER phase2_evidence_span BEFORE INSERT OR UPDATE ON phase2_graph_evidence
 FOR EACH ROW EXECUTE FUNCTION phase2_check_evidence_span();
CREATE TABLE phase2_graph_aliases (
  node_id uuid NOT NULL REFERENCES phase2_graph_nodes(id) ON DELETE CASCADE,
  alias text NOT NULL CHECK(length(trim(alias))>0),
  evidence_id uuid NOT NULL REFERENCES phase2_graph_evidence(id) ON DELETE CASCADE,
  PRIMARY KEY(node_id,alias,evidence_id)
);
CREATE VIEW phase2_current_graph_evidence AS
 SELECT e.*,c.page_id,c.document_version,c.document_hash,c.source_url,c.site
 FROM phase2_graph_evidence e JOIN phase2_current_chunks c ON c.id=e.chunk_id;

ALTER TABLE phase2_requests ADD COLUMN cache_hits integer NOT NULL DEFAULT 0 CHECK(cache_hits>=0);
CREATE TABLE phase2_model_attempts (
  request_id uuid NOT NULL REFERENCES phase2_requests(id) ON DELETE CASCADE,
  attempt integer NOT NULL CHECK(attempt>0),
  status text NOT NULL CHECK(status IN ('running','succeeded','failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  error text,
  PRIMARY KEY(request_id,attempt)
);
