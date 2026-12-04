#!/usr/bin/env python3
"""Validate that the generated Pages artifact is self-contained for app runtime assets."""
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else "_site").resolve()
errors = []

def require(path):
    target = ROOT / path
    if not target.is_file() or target.stat().st_size == 0:
        errors.append(f"missing or empty: {path}")
    return target

for path in [
    "index.html", "service-worker.js", "manifest.webmanifest", "vendor-assets.json",
    "vendor/tailwindcss.js", "vendor/pdf.min.js", "vendor/pdf.worker.min.js",
    "vendor/pdf-lib.min.js", "vendor/tesseract.min.js", "vendor/tesseract-worker.min.js",
    "vendor/tesseract-core/tesseract-core.wasm.js",
    "vendor/tesseract-core/tesseract-core-simd.wasm.js",
    "vendor/tesseract-core/tesseract-core-lstm.wasm.js",
    "vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js",
    "tessdata/heb_rivok.traineddata", "tessdata/heb.traineddata",
    "tessdata/heb_rashi.traineddata", "tessdata/LICENSE", "tessdata/NOTICE",
]:
    require(path)

manifest_path = ROOT / "vendor-assets.json"
vendor_assets = []
if manifest_path.is_file():
    try:
        vendor_assets = json.loads(manifest_path.read_text())
        for item in vendor_assets:
            if not isinstance(item, str) or not item.startswith("./vendor/"):
                errors.append(f"invalid vendor manifest entry: {item!r}")
            else:
                require(item[2:])
    except Exception as exc:
        errors.append(f"invalid vendor-assets.json: {exc}")

class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs = []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("src"):
            self.refs.append(attrs["src"])
        if tag == "link" and attrs.get("href") and (
            "stylesheet" in attrs.get("rel", "").lower()
            or attrs.get("rel") in ("icon", "apple-touch-icon", "manifest")
        ):
            self.refs.append(attrs["href"])

html_path = ROOT / "index.html"
if html_path.is_file():
    parser = Assets()
    parser.feed(html_path.read_text())
    for ref in parser.refs:
        parsed = urlparse(ref)
        if parsed.scheme or parsed.netloc:
            errors.append(f"external runtime HTML dependency: {ref}")
        elif not (ROOT / parsed.path.lstrip("./")).is_file():
            errors.append(f"HTML dependency missing from artifact: {ref}")

# CSS font/image URLs must resolve within the published artifact too.
for css in ROOT.rglob("*.css"):
    for match in re.finditer(r"url\(\s*['\"]?([^'\")]+)", css.read_text(errors="replace")):
        ref = match.group(1).strip()
        if ref.startswith(("data:", "#")):
            continue
        parsed = urlparse(ref)
        if parsed.scheme or parsed.netloc:
            errors.append(f"external CSS dependency in {css.relative_to(ROOT)}: {ref}")
        elif not (css.parent / parsed.path).resolve().is_file():
            errors.append(f"CSS dependency missing: {css.relative_to(ROOT)} -> {ref}")

sw_path = ROOT / "service-worker.js"
if sw_path.is_file():
    sw = sw_path.read_text()
    for required in ("vendor-assets.json", "vendorAssets", "tessdata/heb_rivok.traineddata", ".traineddata", "request.destination === 'worker'"):
        if required not in sw:
            errors.append(f"service worker does not cover required offline asset: {required}")

html = html_path.read_text() if html_path.is_file() else ""
for required in ("workerPath: './vendor/tesseract-worker.min.js'", "corePath: './vendor/tesseract-core'", "langPath: './tessdata'"):
    if required not in html:
        errors.append(f"OCR runtime not configured for local asset: {required}")

# Update checks are user-triggered only; do not poll in the background.
if 'id="btnCheckAppUpdate"' not in html or "appServiceWorkerRegistration.update()" not in html:
    errors.append("manual PWA update button or service-worker refresh missing")
if "window.setInterval(checkAndUpdate" in html or "document.visibilityState === 'visible') checkAndUpdate()" in html:
    errors.append("automatic background update polling should be disabled")

# No remote script/style entry points may be left in the page shell.
if errors:
    print("OFFLINE BUNDLE CHECK FAILED")
    for error in errors:
        print(" -", error)
    raise SystemExit(1)
print(f"OFFLINE BUNDLE CHECK PASSED: {len(vendor_assets)} vendor assets, all runtime links/CSS URLs local.")
