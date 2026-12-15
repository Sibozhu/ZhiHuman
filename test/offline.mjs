// No test of the built extension reaches a live website. A tab's request interception covers what that tab loads,
// not what the extension's own pages fetch: the model host and the side panel ask zhihuman.web.app for the appeals
// list (/appeals/index.json), whose switch puts 「认为误报？去申诉」 on every finished card. When the live index turned
// the switch on, a test clicking the middle of a 知乎 badge hit that entry and opened the live submit page instead
// of highlighting (2026-12-15). So:
//
//   OFFLINE        a Chrome switch for every test that loads the extension: no host name but the loopback's
//                  resolves, so such a fetch fails at once, the same way on every run. A request a test answers
//                  through interception is answered before any name is looked up, and is unaffected.
//   appealsBoard   a stand-in for the website's appeals files on 127.0.0.1, with the switch off or on;
//   useSite        points a copy of dist/ at it (or at any other stand-in) instead of zhihuman.web.app.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { listHash } from "../src/appeal_rules.js";

export const OFFLINE = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1";

const sha12 = (t) => createHash("sha256").update(t).digest("hex").slice(0, 12);
// The files of an appeals list: `keys` are the appealed posts' keys (zhihu:answer:201 …), `submit` the switch.
export function boardFiles({ keys = [], submit = false } = {}) {
  const m = JSON.stringify({ format: 1, month: "2026-12", h: keys.map(listHash).sort() }), removed = JSON.stringify({ format: 1, h: [] });
  return { "/appeals/index.json": JSON.stringify({ format: 1, updated: "2026-12-20T08:00:00Z", submit, months: { "2026-12": sha12(m) }, removed: sha12(removed) }),
    [`/appeals/m/2026-12.json?h=${sha12(m)}`]: m, [`/appeals/removed.json?h=${sha12(removed)}`]: removed };
}

// A stand-in website serving `files` (path with query -> body; reassign `board.files` to change them). `delay(url)`
// may hold an answer back for some milliseconds. `log` holds every request. Close it with `close()`.
export async function appealsBoard({ keys = [], submit = false, files = boardFiles({ keys, submit }), delay = () => 0 } = {}) {
  const board = { files, log: [] };
  const server = createServer((req, res) => {
    board.log.push({ url: req.url, headers: req.headers });
    const body = board.files[req.url];
    const send = () => { res.writeHead(body ? 200 : 404, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "public, max-age=300" }); res.end(body ?? ""); };
    const wait = delay(req.url);
    if (wait) setTimeout(send, wait); else send();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  board.site = `http://127.0.0.1:${server.address().port}/`;
  board.close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); });
  return board;
}

// The extension's own pages fetch the list from the website the build names: in the copy of dist/ at `dir`, `site`.
export function useSite(dir, site) {
  for (const f of ["offscreen.js", "sidepanel.js"]) {
    const t = readFileSync(join(dir, f), "utf8"), n = t.split('"https://zhihuman.web.app/"').length - 1;
    assert.ok(n >= 1, `${f} names the website`);
    writeFileSync(join(dir, f), t.replaceAll('"https://zhihuman.web.app/"', JSON.stringify(site)));
  }
}
