// Draw the framing sheet with the app's fab-card renderer.
// Usage: node sheet.mjs <spacing> <JSON array of dimension names>
//
// The package covers the lumber frame only, so the sheet shows nothing else. It
// names no fastener: that choice is still open in the package (instance.fastening).
import {cardSVG} from '../web/js/render_fab.js';
import {namedFraming} from './framing.mjs';

const [spacing, dimensions] = process.argv.slice(2);
const {mod, names} = namedFraming(spacing);
const template = {
  tools: ['saw', 'framing square', 'tape'],
  procedure: [
    'Cut {stud_count} studs to {stud_len}″ (= {height}″ − {plate_count} plates × 1½″). Cut the plates to {width}″.',
    'Mark the left edge of each stud on the {stud_plates}: {layout}″ from the left end.',
    'Attach the studs to the {stud_plates}.',
    'Attach the second top plate on top of the first.',
  ],
  qc: [
    'Square: both diagonals measure the same',
    'Size: {width}″ × {height}″',
    'Studs at {oc}″ O.C.',
  ],
  salient: ['The last bay is {last_bay}″ because the end stud sits flush with the panel edge.'],
};
process.stdout.write(cardSVG({kind: 'wall', mod}, {framing: {
  id: 'ICHL-015-OC' + spacing, title: 'WALL FRAMING', template, names, dimensions: JSON.parse(dimensions),
}}) + '\n');
