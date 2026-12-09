"""Package a production dist/ for a GitHub release and for the Chrome Web Store."""

import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile


root = Path(__file__).resolve().parents[1]
dist = root / "dist"
manifest = json.loads((dist / "manifest.json").read_text(encoding="utf-8"))
package = json.loads((root / "package.json").read_text(encoding="utf-8"))
if manifest["version"] != package["version"]:
    raise SystemExit("The extension manifest and package.json must use the same release version.")
if "<all_urls>" in manifest["host_permissions"] or "<all_urls>" not in manifest.get("optional_host_permissions", []):
    raise SystemExit("Run npm run build without test permissions before packaging.")

model_assets = {"encoder_graph.onnx", "encoder_graph_fp16.onnx", "inference_config.json", "model_manifest.json", "self_check.json"}
if {file.name for file in (dist / "models").iterdir()} != model_assets:
    raise SystemExit("The release must use the default model with weights downloaded on first use.")

sources = json.loads((dist / "models" / "model_manifest.json").read_text(encoding="utf-8")).get("sources") or []
if not sources or not all(str(source.get("base", "")).startswith("https://") for source in sources):
    raise SystemExit("models_ms/model_manifest.json must list where the model files are published.")

out = root / "release"
out.mkdir(exist_ok=True)


def write_zip(target, base, source=None):
    """Write dist/ (or source) into target, with entry paths relative to base."""
    source = source or dist
    with NamedTemporaryFile(dir=out, suffix=".zip", delete=False) as handle:
        partial = Path(handle.name)
    try:
        with ZipFile(partial, "w", ZIP_DEFLATED) as archive:
            for asset in sorted(source.rglob("*")):
                if asset.is_file():
                    archive.write(asset, asset.relative_to(base).as_posix())
        with ZipFile(partial) as archive:
            if archive.testzip() is not None:
                raise SystemExit("The ZIP did not pass validation.")
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)
    print(f"v{manifest['version']} {target.relative_to(root)} ({target.stat().st_size / 1e6:.2f} MB)")


# GitHub release: unzips to a dist/ folder that Chrome loads in developer mode.
write_zip(out / "zhihuman-chrome.zip", root)
# Chrome Web Store: the store requires manifest.json at the root of the ZIP.
write_zip(out / "zhihuman-chrome-web-store.zip", dist)
# Firefox: loaded as a temporary add-on straight from the ZIP, manifest.json at the root. Built by npm run build:firefox.
firefox = root / "dist-firefox"
if (firefox / "manifest.json").is_file():
    ff = json.loads((firefox / "manifest.json").read_text())
    if ff["version"] != manifest["version"] or "<all_urls>" in ff["host_permissions"]:
        raise SystemExit("dist-firefox is stale or a test build: run npm run build:firefox again.")
    write_zip(out / "zhihuman-firefox.zip", firefox, firefox)
