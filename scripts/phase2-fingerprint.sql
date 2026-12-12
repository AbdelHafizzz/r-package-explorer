-- Stable fingerprints of Phase 1 data; no payloads or credentials are printed.
SELECT 'pages' AS relation,count(*),md5(string_agg(md5(row_to_json(t)::text),'' ORDER BY id)) AS fingerprint FROM pages t
UNION ALL
SELECT 'versions',count(*),md5(string_agg(md5(row_to_json(t)::text),'' ORDER BY page_id,version)) FROM versions t
UNION ALL
SELECT 'page_fetches',count(*),md5(string_agg(md5(row_to_json(t)::text),'' ORDER BY id)) FROM page_fetches t;
