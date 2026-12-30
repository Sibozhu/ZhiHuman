// The changelog: the version being released has an entry, and the right ones are announced.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quietRelease, CHANGELOG, UNANNOUNCED_SINCE, badgeFor, compareVersions, news, releaseNotes } from "../src/changelog.js";

const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
if (quietRelease(version)) {
  assert.equal(releaseNotes(version),"");
  assert.equal(badgeFor(news(CHANGELOG[0].version,version).entries),"");
  assert.ok(compareVersions(version,CHANGELOG[0].version)>0);
} else assert.equal(CHANGELOG[0].version, version, `src/changelog.js has no entry for ${version} at the top`);
for (let i = 0; i < CHANGELOG.length; i++) {
  const e = CHANGELOG[i];
  assert.match(e.version, /^\d+\.\d+\.\d+$/); assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(["action", "feature", "fix"].includes(e.kind), e.version);
  assert.ok(e.items.length >= 1 && e.items.length <= 3, `${e.version}: one to three items`);
  for (const it of e.items) { assert.ok(it.text && !/\n/.test(it.text)); assert.ok(it.action == null || it.action === "bili"); }
  if (i) assert.equal(compareVersions(CHANGELOG[i - 1].version, e.version), 1, "newest first, no repeats");
}
assert.equal(compareVersions("0.9.0", "0.10.0"), -1); assert.equal(compareVersions("1.0", "1.0.0"), 0); assert.equal(compareVersions("0.14.2", "0.14.1"), 1);

const log = [
  { version: "1.5.0", kind: "feature", items: [{ text: "e" }] },
  { version: "1.4.0", kind: "action", items: [{ text: "d" }] },
  { version: "1.3.1", kind: "fix", items: [{ text: "c" }] },
  { version: "1.3.0", kind: "feature", items: [{ text: "b" }] },
  { version: "1.2.0", kind: "feature", items: [{ text: "a" }] },
  { version: "1.1.0", kind: "feature", items: [{ text: "z" }] },
];
const v = (r) => r.entries.map((e) => e.version);
assert.deepEqual(v(news("1.3.0", "1.3.1", log)), [], "a fix alone is not announced");
assert.equal(badgeFor(news("1.3.0", "1.3.1", log).entries), "");
assert.deepEqual(v(news("1.2.0", "1.3.1", log)), ["1.3.0"]);
assert.equal(badgeFor(news("1.2.0", "1.3.1", log).entries), "新");
assert.equal(badgeFor(news("1.3.1", "1.5.0", log).entries), "!", "an action in between marks the icon with !");
assert.deepEqual(v(news("1.5.0", "1.5.0", log)), [], "nothing after it has been seen");
assert.deepEqual(v(news("1.3.0", "1.4.0", log)), ["1.4.0"], "nothing newer than what is running");
const far = news("1.0.0", "1.5.0", log);
assert.deepEqual(v(far), ["1.5.0", "1.4.0", "1.3.0"]); assert.equal(far.more, 2, "older ones are counted, not listed");
assert.ok(CHANGELOG.some((e) => e.version === UNANNOUNCED_SINCE));
assert.deepEqual(v(news(null, version)), v(news(UNANNOUNCED_SINCE, version)), "no record: told what came after the last unannounced version");
assert.ok(news(null, version).entries.length >= 1);
assert.deepEqual(v(news(undefined, "1.5.0", log)), [], "an unreadable record: say nothing");
const fx = [{ version: "2.1.0", kind: "feature", items: [{ text: "a", action: "bili" }] }, { version: "2.0.0", kind: "feature", items: [{ text: "b", action: "bili" }, { text: "c" }] }];
assert.deepEqual(news("1.0.0", "2.1.0", fx, true).entries.map((e) => [e.version, e.items.length]), [["2.0.0", 1]], "items this build cannot offer are left out, and versions left empty with them");
assert.equal(news("1.0.0", "2.1.0", fx, false).entries.length, 2);
assert.equal(releaseNotes("1.3.0", log), "- b\n"); assert.throws(() => releaseNotes("9.9.9", log));
console.log("changelog ok");
