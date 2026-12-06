(function (root) {
  'use strict';
  const VERSION = 2;
  const STRUCTURE = /^(?:פרק|פ[׳״']\s*\S+|סימן|סי[׳״']|חלק|שער|מאמר|דרוש|דרשה|הלכות?|הלכה|סעיף|סע[׳״']|אות|מסכת|מבוא|הקדמה|פתח דבר|ראשי פרקים|תוכן(?:\s+העניינים)?|נספח)(?:\s|$)/i;
  const NUMBERED = /^(?:(?:פרק|סימן|סי[׳״']|חלק|שער|מאמר|דרוש|סעיף|סע[׳״']|הלכות?|הלכה|אות)\s*[א-ת]{1,5}[׳״']?|[א-ת]{1,5}[׳״']|[א-ת]{1,3}[.):-]|\d{1,3}[.):-])\s+\S+/;
  const ENGLISH = /^(?:(?:chapter|part|book|section|appendix)\s+(?:\d{1,3}|[ivxlcdm]+|[a-z]+)\b|(?:introduction|foreword|table of contents|contents|preface)\b)/i;
  const PROSE_OPENERS = /^(?:פרק זהו?|בפרק|בפרקנו|לפרק|הפרק|סימן זה|בסימן|בסי[׳״']|הסימן|חלק זה|בחלק|שער זה|בשער|מאמר זה|במאמר|הלכה למעשה|הלכה זו|בהלכה|סעיף זה|בסעיף|במסכת|מסכת זו)(?:\s|$)/;
  const normalize = s => String(s || '').replace(/[\u0591-\u05c7]/g, '').replace(/\s+/g, ' ').trim();
  function headingDepth(text) {
    const t = normalize(text);
    if (/^(?:חלק|שער|ספר|חטיבה|מסכת|part|book|appendix)(?:\s|$)/i.test(t)) return 0;
    if (/^(?:פרק|מאמר|דרוש|דרשה|chapter|introduction|foreword|מבוא|הקדמה)/i.test(t)) return 1;
    if (/^(?:סימן|סי[׳״']|הלכות?|הלכה|section|סעיף|נספח)/i.test(t)) return 2;
    if (/^אות(?:\s|$)/i.test(t)) return 3;
    return 1;
  }
  function isCandidate(text) {
    const t = normalize(text);
    if (t.length < 3 || t.length > 100 || /[.!?]{2,}/.test(t) || PROSE_OPENERS.test(t)) return false;
    const words = t.split(/\s+/).filter(Boolean);
    if (words.length > 12) return false;
    // Full-sentence punctuation is a strong sign that this is body text, not a heading.
    if (words.length > 5 && /[.!?׃]$/.test(t)) return false;
    return STRUCTURE.test(t) || NUMBERED.test(t) || ENGLISH.test(t);
  }
  function flattenOutline(items, pdfDoc) {
    const out = [];
    const seen = new Set();
    const walk = async (nodes, depth) => {
      for (const item of nodes || []) {
        let page = null;
        try {
          let dest = item.dest;
          if (typeof dest === 'string') dest = await pdfDoc.getDestination(dest);
          if (Array.isArray(dest) && dest[0]) page = (await pdfDoc.getPageIndex(dest[0])) + 1;
        } catch (_) {}
        const title = normalize(item.title);
        if (title && page >= 1 && page <= pdfDoc.numPages) {
          const key = page + '::' + title.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            out.push({ title, page, depth: Math.min(8, depth), source: 'pdf-outline', confidence: 1 });
          }
        }
        if (item.items?.length) await walk(item.items, depth + 1);
      }
    };
    return walk(items, 0).then(() => out.sort((a, b) => a.page - b.page || a.depth - b.depth));
  }
  function makeOcrLines(ocrText, pageHeight) {
    return String(ocrText || '').split(/\r?\n+/).map((text, index) => ({
      text: normalize(text), y: pageHeight - 90 - index * 18,
      size: 14, median: 10, pageHeight, source: 'ocr'
    })).filter(line => line.text);
  }
  async function build(pdfDoc, options = {}) {
    const outline = await pdfDoc.getOutline().catch(() => null);
    if (outline?.length) {
      const entries = await flattenOutline(outline, pdfDoc);
      if (entries.length) return { version: VERSION, source: 'pdf-outline', entries };
    }
    const pages = [];
    const occurrences = new Map();
    const total = pdfDoc.numPages;
    const yieldUi = () => new Promise(resolve => setTimeout(resolve, 0));
    for (let start = 1; start <= total; start += 12) {
      const end = Math.min(total, start + 11);
      const batch = await Promise.all(Array.from({ length: end - start + 1 }, (_, i) => start + i).map(async pageNum => {
        try {
          const page = await pdfDoc.getPage(pageNum);
          const content = await page.getTextContent();
          const pageHeight = page.getViewport({ scale: 1 }).height || 800;
          const items = content.items.filter(x => x.str && x.str.trim() && x.transform);
          const embeddedText = items.map(x => x.str).join(' ');
          const readableCount = (embeddedText.match(/[A-Za-z\u0590-\u05ff]/g) || []).length;
          const hasReadableText = items.length > 0 && readableCount >= Math.min(8, Math.ceil(embeddedText.length * 0.12));
          const ocrText = String(options.ocrTexts?.[pageNum] || '').trim();
          const embeddedHasHebrew = /[\u0590-\u05ff]/.test(embeddedText);
          const cachedOcrHasHebrew = /[\u0590-\u05ff]/.test(ocrText);
          // Prefer saved Hebrew OCR over a hidden text layer that contains only Latin glyph noise.
          if (!hasReadableText || (!embeddedHasHebrew && cachedOcrHasHebrew)) {
            if (!ocrText) return { page: pageNum, lines: [] };
            return { page: pageNum, lines: makeOcrLines(ocrText, pageHeight), source: 'ocr' };
          }
          const heights = items.map(x => Math.abs(x.transform[3]) || x.height || 0).filter(x => x > 0).sort((a,b)=>a-b);
          const middle = Math.floor(heights.length / 2);
          const median = (heights.length % 2 ? heights[middle] : (heights[middle - 1] + heights[middle]) / 2) || 10;
          const buckets = new Map();
          for (const item of items) {
            const y = Math.round(item.transform[5] / 3) * 3;
            if (!buckets.has(y)) buckets.set(y, []);
            buckets.get(y).push(item);
          }
          const lines = [...buckets.entries()].flatMap(([y, row]) => {
            row.sort((a,b)=>a.transform[4]-b.transform[4]);
            const columns = [];
            let group = [];
            for (const item of row) {
              const previous = group[group.length - 1];
              const gap = previous ? item.transform[4] - (previous.transform[4] + (previous.width || 0)) : 0;
              if (group.length && gap > 42) { columns.push(group); group = []; }
              group.push(item);
            }
            if (group.length) columns.push(group);
            return columns.map(column => {
              const text = normalize(column.map(x=>x.str).join(' '));
              const size = column.reduce((m,x)=>Math.max(m,Math.abs(x.transform[3]) || x.height || 0),0);
              return { text, y, size, median, pageHeight };
            });
          }).filter(x=>x.text);
          return { page: pageNum, lines, source: 'pdf-text-layer' };
        } catch (_) { return { page: pageNum, lines: [] }; }
      }));
      pages.push(...batch);
      if (options.onProgress) options.onProgress(end, total);
      await yieldUi();
    }
    for (const p of pages) for (const l of p.lines) {
      const key = normalize(l.text).toLowerCase();
      occurrences.set(key, (occurrences.get(key) || 0) + 1);
    }
    const lineSpacing = new Map();
    for (const p of pages) {
      const ys = [...new Set(p.lines.map(line => line.y))].sort((a, b) => b - a);
      const gaps = ys.slice(1).map((y, index) => ys[index] - y).filter(gap => gap > 1);
      const sortedGaps = [...gaps].sort((a, b) => a - b);
      const middleGap = Math.floor(sortedGaps.length / 2);
      const typicalGap = sortedGaps.length >= 2
        ? (sortedGaps.length % 2 ? sortedGaps[middleGap] : (sortedGaps[middleGap - 1] + sortedGaps[middleGap]) / 2)
        : 18;
      ys.forEach((y, index) => {
        const gapBefore = index === 0 ? typicalGap : ys[index - 1] - y;
        const gapAfter = index === ys.length - 1 ? typicalGap : y - ys[index + 1];
        lineSpacing.set(p.page + '::' + y, gapBefore > typicalGap * 1.5 || gapAfter > typicalGap * 1.5);
      });
    }
    const candidates = [];
    for (const p of pages) {
      const eligible = p.lines.filter(l => {
        const repeated = (occurrences.get(normalize(l.text).toLowerCase()) || 0) > Math.max(2, Math.ceil(total * 0.025));
        return !repeated && isCandidate(l.text);
      });
      for (const line of eligible) {
        const structural = STRUCTURE.test(line.text) || ENGLISH.test(line.text);
        const numbered = NUMBERED.test(line.text);
        const prominent = line.size >= line.median * 1.12;
        const upper = line.y > line.pageHeight * 0.52;
        const isolated = lineSpacing.get(p.page + '::' + line.y) === true;
        let score = (structural ? 0.46 : 0) + (numbered ? 0.30 : 0) + (prominent ? 0.20 : 0) + (upper ? 0.06 : 0) + (isolated ? 0.14 : 0);
        if (line.text.length > 72) score -= 0.12;
        if (line.source === 'ocr' && structural && numbered) score += 0.04;
        if (score >= 0.50) candidates.push({ title: line.text, page: p.page, depth: headingDepth(line.text), source: 'detected-text', confidence: Math.min(0.98, score) });
      }
    }
    const deduped = [];
    const seen = new Set();
    for (const item of candidates.sort((a,b)=>a.page-b.page || a.depth-b.depth)) {
      const key = item.page + '::' + normalize(item.title).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }
    return { version: VERSION, source: 'detected-text', entries: deduped, scannedPages: pages.filter(p=>!p.lines.length).length, ocrPages: pages.filter(p=>p.source === 'ocr').length, totalPages: total };
  }
  root.ChapterIndexer = { version: VERSION, build, isCandidate, normalize, headingDepth };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ChapterIndexer;
})(typeof window !== 'undefined' ? window : globalThis);
