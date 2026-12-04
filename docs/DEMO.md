# Narrated operator demo · target 7–9 minutes

Before recording, run the evidence suite and have a completed export. Keep passwords and bearer tokens off screen. Pre-stage long public crawls and the benchmark; record their start and the end of that same run. Use terminal logs for the same run ID when cutting idle time.

| Time | Action to show | Explanation |
|---|---|---|
| 0:00–0:45 | Start Compose with one command, open localhost:3000, show service status. | PostgreSQL coordinates independent worker containers. A new checkout provisions credentials and runs migrations. |
| 0:45–1:45 | Show three public crawl IDs, source URLs and saved package documents; show a browser-rendered result and the paginated C listing. | Compare package version, license and dependencies across CRAN, rdrr.io and METACRAN. Explain which host needs JS and how the origin limit is shared. |
| 1:45–3:15 | Run the crash command with two containers. Show the commit log, container kill, survivor claim and SQL result for the same job. | A job can be delivered again between commit and queue acknowledgement. The logical job ID makes repeated writes idempotent. |
| 3:15–4:30 | Run failures, inspect origin timestamps and both DLQ rows. Demonstrate admin retry. | One response returns 429 and then 200. The five-second endpoint exceeds its timeout. The permanent 503 exhausts its attempts. Explain Retry-After, backoff and jitter. |
| 4:30–5:15 | Show containers at 1, 2 and 4 and the measured benchmark.csv/chart. | Same 546 URLs, count and timing definition; explain the observed speedup with the host and database limits. |
| 5:15–6:30 | Run versioning; compare changed and unchanged histories. Show 410 and preserved old revision. | HTTP validators avoid reprocessing; a cleaned-content hash detects changes. |
| 6:30–8:00 | Show viewer search, site filter, highlighted snippet, raw HTML and document history. Then show admin start/retry controls. | The server independently enforces both roles. End with sample counts and actual CI status. |
