import "dotenv/config";
import { PgBoss } from "pg-boss";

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

  try {
    const queue = "fetch-page";
    await boss.createQueue(queue);

    const url = process.argv[2] ?? "http://127.0.0.1:8080/hoodie.html";
    const isCrashDemo = new URL(url).searchParams.has("crash-demo");

    const jobId = await boss.send(
      queue,
      { url },
      isCrashDemo ? { retryLimit: 1, expireInSeconds: 60 } : {},
    );
    console.log("Queued hoodie job:", jobId);
  } finally {
    await boss.stop();
  }
}

main().catch((error) => {
  console.error("Could not enqueue job:", error.message);
  process.exitCode = 1;
});
