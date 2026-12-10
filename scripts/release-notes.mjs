// Print the notes of a version's GitHub release, from src/changelog.js.
//
//   node scripts/release-notes.mjs [version]     (default: the version in package.json)
import { readFileSync } from "node:fs";
import { releaseNotes } from "../src/changelog.js";
const version = process.argv[2] ?? JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
process.stdout.write(releaseNotes(version));
