// =====================================================
// TEXT METRICS — how wide a line of sheet text prints, without a browser.
//
// The fab card wraps and places text itself (SVG has no word wrap), and it is
// also rendered in Node, where there is no getBBox. Widths are the standard
// Helvetica/Arial advance widths in 1/1000 em. Characters those fonts take
// from a fallback font (primes, eighths) use the widest value we expect, so an
// estimate errs wide and text never runs past its column.
// =====================================================
const W = {};
const set = (chars, w) => { for (const c of chars) W[c] = w; };
set("ijl'", 222); set(' !,./:;I[]\\ft·', 278); set('-()`r"', 355);
set('ckJsvxyz', 500); set('abdeghnopqu0123456789?_$#L–', 556);
set('+<=>~×−', 584); set('FTZ', 611); set('ABEKPSVXY&', 667);
set('CDHNRUwØ', 722); set('GOQ', 778); set('mM', 833); set('%W', 944);
set('@—→', 1015); set('⅛¼⅜½⅝¾⅞', 850); set('″', 520); set('′', 300);
set('•', 360); set('□', 800); set('’', 222);

const BOLD = 1.09;    // Helvetica Bold against regular
const MARGIN = 1.03;  // Helvetica Neue sets slightly wider than Arial

// opts: { bold, spacing } — spacing is letter-spacing in px.
export function textWidth(str, size, opts = {}) {
  const chars = [...String(str)];
  const em = chars.reduce((sum, c) => sum + (W[c] ?? 800), 0) / 1000;
  return em * size * MARGIN * (opts.bold ? BOLD : 1) + chars.length * (opts.spacing || 0);
}

// Word-wrap to a pixel width. A single word wider than the line stays whole.
export function wrapText(str, maxWidth, size, opts = {}) {
  const lines = [];
  let cur = '';
  for (const word of String(str).trim().split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(next, size, opts) > maxWidth) { lines.push(cur); cur = word; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
