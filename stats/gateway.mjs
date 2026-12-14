// Run behind a trusted ingress. No client credential, raw access logging or per-user records.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

export function valid(x) {
  const uint = v => Number.isSafeInteger(v) && v >= 0;
  return !!x && Object.keys(x).sort().join() === "activeDays,chars,detections,id,schema,scores" &&
    x.schema === 2 && typeof x.id === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x.id) &&
    uint(x.detections) && x.detections >= 5 && x.detections <= 50000 &&
    uint(x.chars) && x.chars >= x.detections && x.chars <= 500000000 &&
    uint(x.activeDays) && x.activeDays <= Math.min(366, x.detections) &&
    Array.isArray(x.scores) && x.scores.length === 101 && x.scores.every(uint) &&
    x.scores.reduce((a,b) => a+b, 0) === x.detections;
}
export function digest(x) {
  return createHash("sha256").update(JSON.stringify([x.id,x.chars,x.activeDays,x.detections,x.scores])).digest("hex");
}
export function store(path) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, hash TEXT, received INTEGER);
    CREATE INDEX IF NOT EXISTS expiry ON receipts(received);
    CREATE TABLE IF NOT EXISTS daily(day TEXT PRIMARY KEY, n INTEGER, chars INTEGER, active INTEGER, hist TEXT);`);
  function accept(x, time = Date.now()) {
    const day = new Date(time).toISOString().slice(0,10);
    db.exec("BEGIN IMMEDIATE");
    try {
      const h = digest(x);
      db.prepare("DELETE FROM receipts WHERE received < ?").run(time-14*86400000);
      const old = db.prepare("SELECT hash FROM receipts WHERE id=?").get(x.id);
      if (old) { db.exec("COMMIT"); return old.hash === h ? 200 : 409; }
      db.prepare("INSERT INTO receipts VALUES(?,?,?)").run(x.id,h,time);
      const row = db.prepare("SELECT hist FROM daily WHERE day=?").get(day);
      const prior = row ? JSON.parse(row.hist) : [];
      const hist = x.scores.map((v,i) => v+(prior[i] ?? 0));
      db.prepare(`INSERT INTO daily VALUES(?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET
        n=n+excluded.n, chars=chars+excluded.chars, active=active+excluded.active, hist=excluded.hist`)
        .run(day,x.detections,x.chars,x.activeDays,JSON.stringify(hist));
      db.exec("COMMIT");
      return 201;
    } catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  function snapshot(now = Date.now()) {
    // Only closed UTC days. Avoid exposing the counts of the last individual submission.
    const until = new Date(now).toISOString().slice(0,10);
    const total = db.prepare("SELECT sum(n) detections,sum(chars) chars,sum(active) activeDays FROM daily WHERE day<?").get(until);
    if (!total.detections) return null;
    const days = db.prepare("SELECT day,n FROM daily WHERE day<? ORDER BY day DESC LIMIT 30").all(until).reverse();
    return { until, ...total, days };
  }
  return { accept, snapshot, close: () => db.close() };
}
export function gateway(repo, origin) {
  let minute = 0, requests = 0;
  return createServer(async (req,res) => {
    const reply = (code,data) => { res.writeHead(code, { "Content-Type":"application/json","Cache-Control":"no-store" }); res.end(JSON.stringify(data)); };
    if (req.url === "/community.json" && req.method === "GET") {
      try { const data = await repo.snapshot(); return reply(data ? 200 : 404,data); } catch { return reply(503); }
    }
    if (req.url !== "/v1/counts") return reply(404);
    if (req.headers.origin && req.headers.origin !== origin) return reply(403);
    if (origin) res.setHeader("Access-Control-Allow-Origin",origin);
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Headers","Content-Type");
      res.setHeader("Access-Control-Allow-Methods","POST");return reply(204);
    }
    if (req.method !== "POST" || req.headers["content-type"] !== "application/json") return reply(400);
    const slot = Math.floor(Date.now()/60000);
    if (slot !== minute) { minute = slot; requests = 0; }
    if (++requests > 120) return reply(429);
    let x, buf = "";
    try {
      for await (const part of req) {
        if (Buffer.byteLength(buf)+part.length > 2048) return reply(413);
        buf += part;
      }
      x = JSON.parse(buf);
      if (!valid(x)) return reply(400);
    } catch { return reply(400); }
    try {
      const status = await repo.accept(x);
      return reply(status,status < 300 ? { id:x.id } : {});
    } catch { return reply(503); }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  gateway(store(process.env.STATS_DB || ":memory:"),process.env.STATS_ORIGIN).listen(8787,"127.0.0.1");
}
