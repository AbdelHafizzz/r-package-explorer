CREATE TABLE phase2_graph_configs (
 hash char(64) PRIMARY KEY CHECK(hash ~ '^[0-9a-f]{64}$'),
 index_config_hash char(64) NOT NULL REFERENCES phase2_index_configs(hash),
 configuration jsonb NOT NULL,
 page_ids bigint[],
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE phase2_graph_state (
 chunk_id uuid NOT NULL REFERENCES phase2_chunks(id),
 config_hash char(64) NOT NULL REFERENCES phase2_graph_configs(hash),
 status text NOT NULL CHECK(status IN ('queued','generating','ready','rejected','failed')),
 request_id uuid REFERENCES phase2_requests(id),
 error text,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(chunk_id,config_hash)
);
CREATE TABLE phase2_graph_rejections (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 chunk_id uuid NOT NULL REFERENCES phase2_chunks(id),
 config_hash char(64) NOT NULL REFERENCES phase2_graph_configs(hash),
 reason text NOT NULL,
 output_hash char(64),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE phase2_graph_evidence ADD COLUMN observations jsonb NOT NULL DEFAULT '{}';
CREATE TABLE phase2_graph_merges (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 node_id uuid NOT NULL,
 canonical_key text NOT NULL,
 node_type text NOT NULL,
 old_mention jsonb NOT NULL,
 new_mention jsonb NOT NULL,
 rule text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(node_id,new_mention)
);
CREATE OR REPLACE VIEW phase2_current_graph_evidence AS
 SELECT e.id,e.node_id,e.edge_id,e.chunk_id,e.span_start,e.span_end,e.quote,e.method,e.config_hash,e.ontology_version,
 c.page_id,c.document_version,c.document_hash,c.source_url,c.site
 FROM phase2_graph_evidence e JOIN phase2_current_chunks c ON c.id=e.chunk_id
 JOIN phase2_graph_configs k ON k.hash=e.config_hash AND k.active
 JOIN phase2_index_configs i ON i.hash=c.config_hash AND i.active;
CREATE VIEW phase2_current_graph_nodes AS
 SELECT n.* FROM phase2_graph_nodes n WHERE EXISTS
 (SELECT 1 FROM phase2_current_graph_evidence e WHERE e.node_id=n.id);
CREATE VIEW phase2_current_graph_edges AS
 SELECT g.* FROM phase2_graph_edges g WHERE EXISTS
 (SELECT 1 FROM phase2_current_graph_evidence e WHERE e.edge_id=g.id);
