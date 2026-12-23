// FlyFightWin sync: a small Cloudflare Worker in front of D1. No codes or training data live in this file.
// Secrets: PAIR_HASH, READ_HASH (SHA-256 of the codes). Var: ALLOWED_ORIGIN (the app's address).
export const LIMITS = { body: 256 * 1024, items: 60, page: 100, wrong: 10, lockMs: 15 * 60e3, aheadMs: 60e3 };
const KEY = /^[rs]:[^\u0000-\u001f]{1,400}$/;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
function same(a, b) {
  if (typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
// Whose entry is it? Anything shared belongs to Zack.
export function ownerOf(k, value) {
  if (k.startsWith("r:")) return value?.athlete === "h" ? "h" : "z";
  return /^s:mods:.*-h$/.test(k) || /^s:[a-z]+:h(:|$)/.test(k) ? "h" : "z";
}
async function readBody(request) {
  if (Number(request.headers.get("content-length")) > LIMITS.body) return null;
  const reader = request.body?.getReader(), parts = [];
  if (!reader) return "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMITS.body) { await reader.cancel(); return null; }
    parts.push(value);
  }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}
async function whoIs(request, env, now) {
  let ip = request.headers.get("cf-connecting-ip") || "local";
  if (ip.includes(":")) ip = ip.split(":").slice(0, 4).join(":"); // one home = one IPv6 /64
  const who = (await sha(`${env.PAIR_HASH}|${ip}`)).slice(0, 32);
  const row = await env.DB.prepare("SELECT fails, until FROM wrong_codes WHERE who = ?1").bind(who).first();
  if (row && row.until > now && row.fails >= LIMITS.wrong) return { locked: Math.ceil((row.until - now) / 1000) };
  const code = /^Bearer (\S{20,200})$/.exec(request.headers.get("authorization") || "")?.[1];
  const h = await sha(code || "");
  if (code && same(h, env.PAIR_HASH)) return { role: "write" };
  if (code && same(h, env.READ_HASH)) return { role: "read" };
  await env.DB.batch([
    env.DB.prepare("DELETE FROM wrong_codes WHERE until <= ?1").bind(now),
    env.DB.prepare("INSERT INTO wrong_codes VALUES (?1, 1, ?2) ON CONFLICT(who) DO UPDATE SET fails = fails + 1, until = excluded.until").bind(who, now + LIMITS.lockMs),
  ]);
  return {};
}
async function changes(env, since) {
  const [rows, meta] = await env.DB.batch([
    env.DB.prepare("SELECT k, value AS v, edited_at AS t, seq FROM items WHERE seq > ?1 ORDER BY seq LIMIT ?2").bind(since, LIMITS.page),
    env.DB.prepare("SELECT seq, epoch FROM meta"),
  ]);
  const items = rows.results, more = items.length === LIMITS.page, m = meta.results[0];
  return { epoch: m.epoch, items: items.map(({ k, v, t }) => ({ k, v, t })), next: more ? items.at(-1).seq : m.seq, more };
}
async function push(env, body, now) {
  if (!["z", "h"].includes(body?.by) || !Array.isArray(body.items) || body.items.length > LIMITS.items) return null;
  const good = new Map(), bad = [];
  for (const it of body.items) {
    let value;
    try { value = JSON.parse(it.v); } catch {}
    const ok = typeof it?.k === "string" && KEY.test(it.k) && typeof it.v === "string" && value !== undefined &&
      Number.isSafeInteger(it.t) && it.t >= 0 && (it.k[0] === "s" || (value && value.id === it.k.slice(2)));
    if (!ok) { bad.push(String(it?.k)); continue; }
    // A phone clock that runs ahead must not win forever.
    good.set(it.k, { k: it.k, v: it.v, h: (await sha(it.v)).slice(0, 32), t: Math.min(it.t, now + LIMITS.aheadMs), r: ownerOf(it.k, value) === body.by ? 1 : 0 });
  }
  const list = JSON.stringify([...good.values()]);
  const N = "WITH n AS (SELECT key AS i, value->>'k' AS k, value->>'v' AS v, value->>'h' AS h, value->>'t' AS t, value->>'r' AS r FROM json_each(?1))";
  const wins = "(n.t > c.edited_at OR (n.t = c.edited_at AND n.r > c.rank))";
  const keep = "INSERT OR IGNORE INTO history (k, value, hash, edited_at, by_person, kept_at, reason)";
  // One transaction: keep the losing versions, then write the winners.
  const out = await env.DB.batch([
    env.DB.prepare(`${N} ${keep} SELECT c.k, c.value, c.hash, c.edited_at, c.by_person, ?2, 'replaced' FROM n JOIN items c ON c.k = n.k WHERE n.h <> c.hash AND ${wins}`).bind(list, now),
    env.DB.prepare(`${N} ${keep} SELECT n.k, n.v, n.h, n.t, ?3, ?2, 'older' FROM n JOIN items c ON c.k = n.k WHERE n.h <> c.hash AND NOT ${wins}`).bind(list, now, body.by),
    env.DB.prepare(`${N} INSERT INTO items (k, value, hash, edited_at, by_person, rank, seq)
      SELECT n.k, n.v, n.h, n.t, ?2, n.r, (SELECT seq FROM meta) + n.i + 1 FROM n WHERE true
      ON CONFLICT(k) DO UPDATE SET value = excluded.value, hash = excluded.hash, edited_at = excluded.edited_at, by_person = excluded.by_person, rank = excluded.rank, seq = excluded.seq
      WHERE excluded.edited_at > items.edited_at OR (excluded.edited_at = items.edited_at AND excluded.hash <> items.hash AND excluded.rank > items.rank)`).bind(list, body.by),
    env.DB.prepare("UPDATE meta SET seq = seq + ?1").bind(good.size),
    env.DB.prepare(`${N} SELECT c.k, c.value AS v, c.edited_at AS t FROM n JOIN items c ON c.k = n.k WHERE c.hash <> n.h`).bind(list),
    env.DB.prepare("SELECT seq, epoch FROM meta"),
  ]);
  const m = out[5].results[0];
  return { epoch: m.epoch, from: m.seq - good.size, to: m.seq, winners: out[4].results, bad };
}
async function status(env, role) {
  const [c, m, h] = await env.DB.batch([
    env.DB.prepare("SELECT CASE WHEN k LIKE 's:%' THEN 'setting' ELSE (value->>'type') || ':' || (value->>'athlete') END AS kind, COUNT(*) AS n, MAX(edited_at) AS last FROM items GROUP BY kind"),
    env.DB.prepare("SELECT seq, epoch FROM meta"),
    env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM history"),
  ]);
  return { role, ...m.results[0], counts: Object.fromEntries(c.results.map((x) => [x.kind, x.n])), lastEdit: Math.max(0, ...c.results.map((x) => x.last)), history: h.results[0].n };
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin"), url = new URL(request.url), now = Date.now();
    const headers = { "content-type": "application/json", "cache-control": "no-store", vary: "Origin", "x-content-type-options": "nosniff" };
    const reply = (code, data, extra) => new Response(data === undefined ? null : JSON.stringify(data), { status: code, headers: { ...headers, ...extra } });
    if (origin && origin !== env.ALLOWED_ORIGIN) return reply(403, { error: "not allowed" });
    if (origin) headers["access-control-allow-origin"] = origin;
    if (request.method === "OPTIONS")
      return reply(204, undefined, { "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "86400" });
    try {
      const who = await whoIs(request, env, now);
      if (who.locked) return reply(429, { error: "too many wrong codes" }, { "retry-after": String(who.locked) });
      if (!who.role) return reply(401, { error: "wrong code" });
      const at = `${request.method} ${url.pathname}`;
      if (at === "GET /v1/status") return reply(200, await status(env, who.role));
      if (at === "GET /v1/changes") {
        const since = Number(url.searchParams.get("since") || 0);
        return Number.isSafeInteger(since) && since >= 0 ? reply(200, await changes(env, since)) : reply(400, { error: "bad request" });
      }
      if (at === "POST /v1/push") {
        if (who.role !== "write" || !origin) return reply(403, { error: "read-only" });
        const text = await readBody(request);
        if (text === null) return reply(413, { error: "too large" });
        let body;
        try { body = JSON.parse(text); } catch {}
        const res = await push(env, body, now);
        return res ? reply(200, res) : reply(400, { error: "bad request" });
      }
      return reply(404, { error: "not found" });
    } catch {
      return reply(503, { error: "try again" }); // never echo details
    }
  },
};
