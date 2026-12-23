// Makes the two sync codes, or replaces them. Never prints a code.
//   node cloud/codes.mjs pairing|read-only|both
// Codes are saved in ~/.config/flyfightwin (readable only by you); Cloudflare gets only their SHA-256 hashes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const which = process.argv[2], dir = process.env.FFW_CONFIG || path.join(os.homedir(), ".config/flyfightwin");
const KINDS = { pairing: ["pairing-code.txt", "PAIR_HASH"], "read-only": ["read-only-code.txt", "READ_HASH"] };
const todo = which === "both" ? Object.keys(KINDS) : KINDS[which] ? [which] : null;
if (!todo) { console.error("Say which code: pairing, read-only or both"); process.exit(1); }
const wrangler = process.env.FFW_WRANGLER || path.join(os.homedir(), ".local/share/flyfightwin-tools/node_modules/wrangler/bin/wrangler.js");
const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O or U, so it is hard to misread
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
fs.chmodSync(dir, 0o700);
for (const kind of todo) {
  const [file, secret] = KINDS[kind];
  const code = [...randomBytes(40)].map((b) => ABC[b & 31]).join(""); // 200 random bits
  const hash = createHash("sha256").update(code).digest("hex");
  const target = path.join(dir, file);
  // Save first, switch over only once Cloudflare has accepted the new hash.
  fs.writeFileSync(`${target}.new`, `${code.match(/.{5}/g).join("-")}\n`, { mode: 0o600 });
  const res = spawnSync(process.execPath, [wrangler, "secret", "put", secret], { cwd: path.dirname(fileURLToPath(import.meta.url)), input: hash, encoding: "utf8" });
  if (res.status !== 0) { fs.rmSync(`${target}.new`); console.error(`The ${kind} code was not changed. Cloudflare said:\n${res.stderr || res.stdout}`); process.exit(1); }
  fs.renameSync(`${target}.new`, target);
  console.log(`New ${kind} code saved in ${target}`);
}
