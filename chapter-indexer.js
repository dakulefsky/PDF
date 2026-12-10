(function (root) {
  'use strict';
  const VERSION = 3;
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
  async function build(pdfDoc) {
    const outline = await pdfDoc.getOutline().catch(() => null);
    const entries = outline?.length ? await flattenOutline(outline, pdfDoc) : [];
    return { version: VERSION, source: entries.length ? 'pdf-outline' : 'no-outline', entries };
  }
  root.ChapterIndexer = { version: VERSION, build, isCandidate, normalize, headingDepth };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ChapterIndexer;
})(typeof window !== 'undefined' ? window : globalThis);
