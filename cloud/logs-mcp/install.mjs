// Copies the flyfightwin-logs server to its fixed home outside the repo. Safe to run again after an update.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, "../.."), to = path.join(os.homedir(), ".local/share/flyfightwin-logs");
for (const d of ["src", "data"]) fs.mkdirSync(path.join(to, d), { recursive: true });
fs.copyFileSync(path.join(here, "server.mjs"), path.join(to, "server.mjs"));
for (const f of fs.readdirSync(path.join(repo, "src")).filter((x) => x.endsWith(".js") && x !== "app.js")) fs.copyFileSync(path.join(repo, "src", f), path.join(to, "src", f));
for (const f of fs.readdirSync(path.join(repo, "data")).filter((x) => x.endsWith(".json"))) fs.copyFileSync(path.join(repo, "data", f), path.join(to, "data", f));
fs.writeFileSync(path.join(to, "package.json"), '{"private":true,"type":"module"}\n');
console.log(`Installed in ${to}`);
