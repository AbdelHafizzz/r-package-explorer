import fs from "node:fs";
import { randomBytes } from "node:crypto";
for (const [file, key] of [["db", "POSTGRES_PASSWORD"], ["admin", "ADMIN_PASSWORD"], ["viewer", "VIEWER_PASSWORD"]]) {
  const p = "/secrets/" + file;
  if (process.env[key]) fs.writeFileSync(p, process.env[key], {
    mode: 0o600
  });else if (!fs.existsSync(p)) fs.writeFileSync(p, randomBytes(20).toString("hex"), {
    mode: 0o600,
    flag: "wx"
  });
}
