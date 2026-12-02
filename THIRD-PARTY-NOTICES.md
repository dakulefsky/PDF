# Third-party notices

## Otzaria OneOCR integration

The local OneOCR adapter in `desktop/native-ocr/OneOcrApi.cs` is adapted from
`bridge-min/Ocr.cs` in [YairDaniel11/otzaria-system-tools](https://github.com/YairDaniel11/otzaria-system-tools),
copyright (c) 2026 Torat Esther Gemach. The upstream repository distributes this source under
the [PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0).
The required notice is retained here. This adapted component is intended for personal,
educational, and other non-commercial use only; commercial use requires written permission.

The OneOCR runtime files (`oneocr.dll`, `onnxruntime.dll`, and `oneocr.onemodel`) are
not redistributed by this project. The helper locates and copies them from the user's
existing Windows Snipping Tool installation into the user's local application data folder.


## HeOCR Hebrew OCR models

The bundled HeOCR models are distributed under the Apache License 2.0:

- HeOCR Literature MEASURED v1.0 — modern unpointed Hebrew literary/book print
  ([model card and source notices](https://huggingface.co/HeOCR/heocr-literature-measured)).
- HeOCR P-hist MEASURED v1.1 — historical unpointed Hebrew print
  ([model card and source notices](https://huggingface.co/HeOCR/heocr-p-hist-measured)).
- HeOCR Pointed MEASURED v1.0 — pointed Hebrew print
  ([model card and source notices](https://huggingface.co/HeOCR/heocr-pointed-measured)).

The model weights are downloaded from their versioned upstream releases and checked
against the SHA-256 values published by HeOCR. The upstream model cards and their
NOTICE files provide the detailed training-source credits and license information.
