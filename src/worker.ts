import "dotenv/config";
import { PgBoss } from "pg-boss";
import { fetchPage } from "./fetch-and-save.js";

async function main() {
  const boss = new PgBoss({
    host: process.env.POSTGRES_HOST,
    port: Number(process.env.POSTGRES_PORT),
    database: process.env.POSTGRES_DB,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
  });

  boss.on("error", console.error);
  await boss.start();

  await boss.work<{ url: string }>(
    "fetch-page",
    { includeMetadata: true },
    async ([job]) => {
      console.log(`Picked up ${job.id}, attempt ${job.retryCount + 1}`);
      await fetchPage(job.data.url);

      const isCrashDemo = new URL(job.data.url).searchParams.has("crash-demo");

      if (isCrashDemo && job.retryCount === 0) {
        console.log(
          `Saved. You have 45 seconds to run: docker kill ${process.env.HOSTNAME}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 45_000));
      }
    },
  );

  console.log("Worker is listening for fetch-page jobs.");
}

main().catch((error) => {
  console.error("Worker failed:", error.message);
  process.exitCode = 1;
});
