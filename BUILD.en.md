# Build from source

Chrome and Edge releases use the main usage statistics switch for early delivery. Set `PULSE_DEPLOYMENT` and `PULSE_GATE` (the deployed workers.dev HTTPS origin). Verify `adaptive: true` in `build-info.json`. Signing happens only on the server. Without a gateway the existing schedule continues. The separate pilot still uses `PULSE_PILOT`.

Use Node.js 22.12 or newer.

```bash
npm ci
npm run build
npm test
```

The build produces an unpacked extension in `dist/`. No list is packaged: the public list of appealed posts is downloaded by the running extension (`src/appeals_store.js`). The website is zhihuman.web.app: `SITE_URL=https://zhihuman.web.app/ SITE_BASE=/ npm run site` builds it into `_site/`, and a maintainer publishes it separately. Without `SITE_URL` the build is the old GitHub Pages address (`docs/` on `main`): every page there sends the reader on to the same page on zhihuman.web.app, while the files installed older versions still use (`allowlist.json`, `detector/`, `downloads/` and the like) are served as before. For website updates, a maintainer runs `npm run site:docs` and includes the generated files in the pull request before merging. The tests cover the appeals board's shared rules and pages and the extension's appeal parts, question-page badges, scroll loading, hashing, and numeric conversion. Maintainers can run `python3 scripts/package.py` to package a production build as `release/zhihuman-chrome.zip` for GitHub releases and `release/zhihuman-chrome-web-store.zip` for the Chrome Web Store. `npm run store:check` reports what the store currently has and whether the store ZIP can be submitted; `npm run store:submit -- --confirm` uploads it and submits it for review. See the top of `scripts/publish-store.mjs` for where credentials go.

Include your Chrome version, extension version, and steps to reproduce when reporting a bug. [Open an issue](https://github.com/Sibozhu/ZhiHuman/issues/new)

Run `npm run integrations` to rebuild the hosted detector, userscript, and DSH bundle. For a new integration release, bump the version in `integrations/dsh/package.json` and commit the generated `docs/` files.

## Website and README updates

Record a new GitHub release in `site/roadmap.json`, run `npm run site:docs` and check the actual tag with `npm run site:check -- vX.Y.Z`. Store versions are independent. Routine tests check both READMEs, the roadmap and the example images offline without fetching weights.

After editing sample text or changing models, run `npm run build` and `MODEL_FILES=/path/to/files node scripts/score-examples.mjs --write` with the uncompressed model files. After scoring or editing badge styles, run `node scripts/preview.mjs` on a machine with Chinese fonts, inspect the images and regenerate the docs. Use staged examples and keep user records out of the fixtures.
