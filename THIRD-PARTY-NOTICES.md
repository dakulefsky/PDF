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
