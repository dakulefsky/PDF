const assert = require('node:assert/strict');
const { build, isCandidate, normalize, headingDepth } = require('../chapter-indexer.js');

function item(str, x, y, size = 10) {
  return { str, transform: [0, 0, 0, size, x, y], height: size };
}
async function main() {
  for (const heading of [
    'פרק ראשון', 'סימן א׳', 'Chapter IV', 'א. יסודות', 'א׳ יסודות',
    'פ׳ א', 'מסכת ברכות', 'דרוש א׳', 'תוכן העניינים',
    'Table of Contents', 'Preface', 'Section 3', 'Appendix B'
  ]) assert.equal(isCandidate(heading), true, 'Expected heading candidate: ' + heading);

  for (const prose of [
    'בפרק זה נבאר את הדברים', 'פרק זה נבאר את הדברים',
    'הלכה למעשה נוהגת כך', 'בסימן זה נבאר את העניין',
    'במסכת זו נעסוק בסוגיה', 'בסי׳ זה נבאר את העניין',
    'זהו משפט ארוך שמזכיר פרק ראשון אבל הוא גוף הטקסט.',
    'פרק זהו נושא ארוך מאוד שמוסבר כאן בצורה מפורטת וברורה לקורא'
  ]) assert.equal(isCandidate(prose), false, 'Expected prose rejection: ' + prose);

  assert.equal(normalize('  פֶּרֶק   א׳  '), 'פרק א׳');
  assert.deepEqual(['חלק א', 'פרק א', 'סימן א', 'אות א', 'מסכת ברכות'].map(headingDepth), [0, 1, 2, 3, 0]);
  assert.equal(headingDepth('סי׳ ב'), 2);
  assert.equal(headingDepth('דרוש א׳'), 1);

  const pages = {
    1: [item('ספר לדוגמה', 30, 760, 9), item('פרק ראשון', 170, 690, 20), item('כאן בפרק זה נבאר', 40, 600, 10)],
    2: [item('ספר לדוגמה', 30, 760, 9), item('סימן ב', 180, 680, 18)],
    3: [item('ABCDEFGHIJKLMN', 40, 500, 10)],
    4: [item('ספר לדוגמה', 30, 760, 9), item('א. יסודות', 180, 690, 18)],
    5: [item('ספר לדוגמה', 30, 760, 9), item('הערות', 100, 500, 10)],
    6: [item('ב׳ יסודות', 40, 500, 10), item('זהו גוף הטקסט', 40, 430, 10), item('עוד שורה', 40, 410, 10)]
  };
  const pdf = {
    numPages: 6,
    getOutline: async () => null,
    getPage: async n => ({
      getTextContent: async () => ({ items: pages[n] }),
      getViewport: () => ({ height: 800 })
    })
  };
  const result = await build(pdf, { ocrTexts: { 3: 'שער א\nפתיחה' } });
  assert.equal(result.source, 'detected-text');
  assert.deepEqual(result.entries.map(x => [x.title, x.page]), [['פרק ראשון', 1], ['סימן ב', 2], ['שער א', 3], ['א. יסודות', 4], ['ב׳ יסודות', 6]]);
  assert.equal(result.scannedPages, 0);
  assert.equal(result.ocrPages, 1);
  assert.deepEqual(result.entries.map(x => x.depth), [1, 2, 0, 1, 1]);

  const outlined = {
    numPages: 3,
    getOutline: async () => [
      { title: 'פרק א', dest: [{ ref: 'p2' }], items: [] },
      { title: 'מבוא', dest: [{ ref: 'p1' }], items: [{ title: 'כותרת ללא יעד', dest: null, items: [] }] },
      { title: 'יעד מחוץ למסמך', dest: [{ ref: 'outside' }], items: [] }
    ],
    getDestination: async () => null,
    getPageIndex: async ref => ref.ref === 'p1' ? 0 : ref.ref === 'p2' ? 1 : 99
  };
  const outlineResult = await build(outlined);
  assert.equal(outlineResult.source, 'pdf-outline');
  assert.deepEqual(outlineResult.entries.map(x => [x.title, x.page, x.depth]), [['מבוא', 1, 0], ['פרק א', 2, 0]]);
  console.log('Chapter indexing regression checks passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
