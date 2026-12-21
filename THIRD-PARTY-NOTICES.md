# Third-party notices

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

## Rivok Hebrew OCR model

Rivok Hebrew OCR v2.0 is distributed under the Apache License 2.0:
[RivoksLab/tesseract-heb-rivok](https://github.com/RivoksLab/tesseract-heb-rivok).
The bundled model is downloaded from the versioned v2.0 release and verified by SHA-256.

## DictaRashi OCR model

DictaRashi is © Ometz Shmidman, Yonah Taurog, Aryeh Sanders, Shlomo Bluth,
Moshe Koppel, Joshua Geudalia, and Avi Shmidman. The model is bundled unchanged
from [Dicta-Israel-Center-for-Text-Analysis/dicta_ocr](https://github.com/Dicta-Israel-Center-for-Text-Analysis/dicta_ocr)
under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
Dicta separately granted Otzar Seforim a small-business commercial license to bundle and distribute the model with this application. The accompanying Dicta logo is used for the in-app credit.

## Interface font

Plus Jakarta Sans is bundled from Fontsource under the SIL Open Font License 1.1.
The license is included with the font package.

## Bidirectional text

[bidi-js](https://github.com/lojjic/bidi-js) (MIT license) is used locally to create searchable Hebrew PDF text layers. Its license is bundled with the dependency.

## Standard English OCR

The English best-int model is bundled from the pinned `@tesseract.js-data/eng@1.0.0` distribution (MIT package license; upstream Tesseract language model under Apache 2.0). See [Tesseract tessdata](https://github.com/tesseract-ocr/tessdata_best) and [Tesseract.js language data](https://github.com/naptha/tessdata).
