CREATE TABLE IF NOT EXISTS page_fetches (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    url text NOT NULL,
    status_code integer NOT NULL CHECK (status_code BETWEEN 100 AND 599),
    fetched_at timestamptz NOT NULL,
    raw_html text NOT NULL
);