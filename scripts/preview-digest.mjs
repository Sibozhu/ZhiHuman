import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { roadmap } from "./roadmap.mjs";

// Limit the fingerprint to example-specific inputs. A new release or editorial
// change elsewhere on the site must not require a browser or model to rebuild.
export function previewDigest() {
  const paths = [
    "scripts/preview.mjs", "site/examples.json", "site/examples.js", "site/examples.css", "site/ink.svg",
    "static/zhihu_feed.css", "static/bilibili_feed.css", "static/douban_feed.css",
    ...roadmap.platforms.map(p => "docs/assets/" + p.image),
    "docs/assets/zhihu-answer.webp", "docs/assets/share-zh.jpg",
    "site/hero/readme-zh.webp", "site/hero/readme-en.webp",
  ];
  const hash = createHash("sha256");
  for (const path of paths) {
    const bytes = readFileSync(path);
    hash.update(path + ":" + bytes.length + ":").update(bytes);
  }
  return hash.digest("hex");
}
