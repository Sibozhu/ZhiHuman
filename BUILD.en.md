# Build from source

Use Node.js 22.12 or newer.

```bash
npm ci
npm run build
npm test
```

The build produces an unpacked extension in `dist/` and compiles the allowlist in `allowlist/entries/` into the side panel. `npm run site` builds the preview into `_site/`. GitHub Pages publishes from `docs/` on `main`. For website or allowlist updates, a maintainer runs `npm run site:docs` and includes the generated files in the pull request before merging. The tests cover the allowlist, question-page badges, scroll loading, hashing, and numeric conversion. Maintainers can run `python3 scripts/package.py` to package a production build as `release/zhihuman-chrome.zip` for GitHub releases and `release/zhihuman-chrome-web-store.zip` for the Chrome Web Store. `npm run store:check` reports what the store currently has and whether the store ZIP can be submitted; `npm run store:submit -- --confirm` uploads it and submits it for review. See the top of `scripts/publish-store.mjs` for where credentials go.

Include your Chrome version, extension version, and steps to reproduce when reporting a bug. [Open an issue](https://github.com/Sibozhu/ZhiHuman/issues/new)

Run `npm run integrations` to rebuild the hosted detector, userscript, and DSH bundle. For a new integration release, bump the version in `integrations/dsh/package.json` and commit the generated `docs/` files.
