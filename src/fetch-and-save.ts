import "dotenv/config";
import { Client } from "pg";
export async function fetchPage(url: string, jobId: string | null = null) {
  const target = new URL(url);
  const localFixtures = ["http://fixtures", "http://127.0.0.1:8080", "http://localhost:8080"];
  if (!localFixtures.includes(target.origin)) throw new Error("Use a configured crawl for external sites");
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(12000)
  });
  const html = await response.text();
  const fetchedAt = new Date();
  const client = new Client({
    host: process.env.POSTGRES_HOST,
    port: Number(process.env.POSTGRES_PORT),
    database: process.env.POSTGRES_DB,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD
  });
  await client.connect();
  try {
    const result = await client.query(`INSERT INTO page_fetches (url, status_code, fetched_at, raw_html, job_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (job_id) DO NOTHING
       RETURNING id`, [response.url, response.status, fetchedAt, html, jobId]);
    if (!result.rowCount) {
      console.log("Fetch already committed", jobId);
      return;
    }
    console.log(`Saved fetch ${result.rows[0].id} (HTTP ${response.status})`);
  } finally {
    await client.end();
  }
}
