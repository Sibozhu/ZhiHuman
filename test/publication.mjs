// Offline by default. Supply the GitHub release tag on publication, independent
// of pending store reviews or the in-development version of the extension.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { previewDigest } from "../scripts/preview-digest.mjs";
import { roadmap, syncRoadmapDocs } from "../scripts/roadmap.mjs";
import { quietRelease, CHANGELOG } from "../src/changelog.js";
import { MIN_TEXT_CHARS, countTextChars } from "../src/text_length.js";

const read = file => readFileSync(file, "utf8");
const samples = JSON.parse(read("site/examples.json"));
const model = JSON.parse(read("models_ms/inference_config.json"));
assert.equal(samples.model, model.name.split("-").at(-1), "Recheck the examples with the current model");
for (const [id, {text, pct, chars, strongChars, marks}] of Object.entries(samples.scores)) {
  assert.ok(countTextChars(text) >= MIN_TEXT_CHARS && chars > 0, id);
  let flagged = 0, strong = 0, last = 0;
  for (const [from, to, level] of marks) {
    assert.ok(last <= from && from < to && to <= text.length && ["strong", "weak"].includes(level), id);
    flagged += to - from;
    if (level === "strong") strong += to - from;
    last = to;
  }
  assert.equal(strong, strongChars, id);
  assert.equal(Math.round(flagged / chars * 100), pct, id);
}
assert.equal(previewDigest(), read("site/preview.sha256").trim(), "Run node scripts/preview.mjs after updating examples or badge styles");
if(roadmap.quietRelease) assert.equal(roadmap.quietRelease, "v"+JSON.parse(read("package.json")).version);
const tag = roadmap.quietRelease || roadmap.updates.find(update => update.kind === "release").ref;
if (process.argv[2]) assert.equal(tag, process.argv[2], "Update site/roadmap.json for this GitHub release");
assert.ok(quietRelease(tag.slice(1)) || CHANGELOG.some(item => "v" + item.version === tag), "Missing changelog entry for " + tag);
syncRoadmapDocs(".", "https://github.com/Sibozhu/ZhiHuman", "https://zhihuman.web.app/", (path, expected) => {
  assert.ok(read(path) === expected, path + " is stale. Run npm run site:docs");
});
console.log("Verified bilingual docs, " + tag + " and the platform examples for model " + samples.model);
