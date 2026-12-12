CREATE TABLE phase2_index_configs (
  hash char(64) PRIMARY KEY CHECK(hash ~ '^[0-9a-f]{64}$'),
  name text NOT NULL,
  configuration jsonb NOT NULL,
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE phase2_index_outbox (
  page_id bigint NOT NULL REFERENCES pages(id),
  document_version integer NOT NULL,
  config_hash char(64) NOT NULL REFERENCES phase2_index_configs(hash),
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  dispatched_at timestamptz,
  PRIMARY KEY(page_id,document_version,config_hash)
);
CREATE TABLE phase2_repair_audit (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL,
  page_id bigint NOT NULL REFERENCES pages(id),
  raw_id bigint,
  extractor_hash char(64) NOT NULL,
  old_version integer NOT NULL,
  new_version integer NOT NULL,
  old_hash text NOT NULL,
  new_hash text NOT NULL,
  reason text NOT NULL DEFAULT 'metadata_backfill',
  outcome text NOT NULL CHECK(outcome IN ('changed','unchanged','quarantined','conflict')),
  detail text,
  repaired_at timestamptz NOT NULL DEFAULT now()
);

-- The page update and outbox event commit together, including repair writes.
CREATE FUNCTION phase2_page_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.version > 0 AND NEW.hash IS NOT NULL AND
   (OLD.version IS DISTINCT FROM NEW.version OR OLD.hash IS DISTINCT FROM NEW.hash OR OLD.removed IS DISTINCT FROM NEW.removed) THEN
   INSERT INTO phase2_index_state(page_id,document_version,document_hash,config_hash,status)
     SELECT NEW.id,NEW.version,NEW.hash,hash,CASE WHEN NEW.removed THEN 'excluded' ELSE 'pending' END
     FROM phase2_index_configs WHERE active
     ON CONFLICT(page_id,document_version,config_hash) DO UPDATE SET
       status=excluded.status,error=NULL,updated_at=now();
   INSERT INTO phase2_index_outbox(page_id,document_version,config_hash)
     SELECT NEW.id,NEW.version,hash FROM phase2_index_configs WHERE active
     ON CONFLICT(page_id,document_version,config_hash) DO UPDATE SET dispatched_at=NULL,event_id=gen_random_uuid();
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER phase2_page_changed AFTER UPDATE OF version,hash,removed ON pages
 FOR EACH ROW EXECUTE FUNCTION phase2_page_changed();

CREATE VIEW phase2_current_index_status AS
 SELECT p.id AS page_id,p.url,p.version,p.removed,c.hash AS config_hash,
   CASE WHEN p.removed THEN 'excluded' ELSE coalesce(s.status,'pending') END AS status,s.error
 FROM pages p CROSS JOIN phase2_index_configs c
 LEFT JOIN phase2_index_state s ON (s.page_id,s.document_version,s.config_hash)=(p.id,p.version,c.hash)
 WHERE c.active AND p.version>0;
