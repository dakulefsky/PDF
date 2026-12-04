#!/usr/bin/env bash
set -euo pipefail

APP_BUILD_ID="${APP_BUILD_ID:-local}"
MODEL_REV=afb05c908baaa15c695cd599539a606df9d7afa6
HEB_REV=e12c65a915945e4c28e237a9b52bc4a8f39a0cec

rm -rf _site
mkdir -p _site/icons _site/tessdata _site/vendor/tesseract-core _site/vendor/phosphor/regular _site/vendor/phosphor/fill _site/vendor/phosphor/fonts
cp index.html manifest.webmanifest service-worker.js _site/

# Browser runtime dependencies are pinned and shipped with the published app.
curl --fail --location --retry 3 https://cdn.tailwindcss.com/3.4.17 -o _site/vendor/tailwindcss.js
curl --fail --location --retry 3 https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js -o _site/vendor/pdf.min.js
curl --fail --location --retry 3 https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js -o _site/vendor/pdf.worker.min.js
curl --fail --location --retry 3 https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js -o _site/vendor/pdf-lib.min.js
curl --fail --location --retry 3 https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js -o _site/vendor/tesseract.min.js
curl --fail --location --retry 3 https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js -o _site/vendor/tesseract-worker.min.js

CORE_BASE=https://cdn.jsdelivr.net/npm/tesseract.js-core@5.0.0
for asset in tesseract-core.wasm.js tesseract-core.wasm tesseract-core-simd.wasm.js tesseract-core-simd.wasm tesseract-core-lstm.wasm.js tesseract-core-lstm.wasm tesseract-core-simd-lstm.wasm.js tesseract-core-simd-lstm.wasm; do
  curl --fail --location --retry 3 "${CORE_BASE}/${asset}" -o "_site/vendor/tesseract-core/${asset}"
done

npm pack @phosphor-icons/web@2.1.1 --pack-destination /tmp
mkdir -p /tmp/phosphor
tar -xzf /tmp/phosphor-icons-web-2.1.1.tgz -C /tmp/phosphor
cp -R /tmp/phosphor/package/src/regular/. _site/vendor/phosphor/regular/
cp -R /tmp/phosphor/package/src/fill/. _site/vendor/phosphor/fill/
# The stylesheets reference font files in ../fonts; include them alongside the CSS.
if [ -d /tmp/phosphor/package/src/fonts ]; then
  cp -R /tmp/phosphor/package/src/fonts/. _site/vendor/phosphor/fonts/
fi

MODEL_BASE="https://raw.githubusercontent.com/RivoksLab/tesseract-heb-rivok/${MODEL_REV}"
curl --fail --location --retry 3 "${MODEL_BASE}/tessdata/heb_rivok.traineddata" -o _site/tessdata/heb_rivok.traineddata
curl --fail --location --retry 3 "${MODEL_BASE}/LICENSE" -o _site/tessdata/LICENSE
curl --fail --location --retry 3 "${MODEL_BASE}/NOTICE" -o _site/tessdata/NOTICE
curl --fail --location --retry 3 "https://raw.githubusercontent.com/AvtechScientific/tessdata_contrib/dfae088deccd8a1b2b16027f8ff4fec782099e4e/heb_rashi/fast/heb_rashi.traineddata" -o _site/tessdata/heb_rashi.traineddata
curl --fail --location --retry 3 "https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/${HEB_REV}/heb.traineddata" -o _site/tessdata/heb.traineddata

test "$(wc -c < _site/tessdata/heb_rivok.traineddata)" -gt 5000000
test -s _site/tessdata/heb_rashi.traineddata
test -s _site/tessdata/heb.traineddata
test -s _site/vendor/tesseract-core/tesseract-core-simd-lstm.wasm

python3 - <<'PY'
import json
from pathlib import Path
root = Path("_site")
assets = sorted("./" + p.relative_to(root).as_posix() for p in (root / "vendor").rglob("*") if p.is_file())
(root / "vendor-assets.json").write_text(json.dumps(assets) + "\n")
PY

cp icons/otzar-icon.svg icons/otzar-icon-192.png icons/otzar-icon-512.png _site/icons/
touch _site/.nojekyll
python3 - <<'PY'
import json
import os
from pathlib import Path
build_id = os.environ["APP_BUILD_ID"]
for name in ("index.html", "service-worker.js"):
    path = Path("_site") / name
    path.write_text(path.read_text().replace("__APP_BUILD_ID__", build_id))
(Path("_site") / "app-version.json").write_text(json.dumps({"version": build_id}) + "\n")
PY
