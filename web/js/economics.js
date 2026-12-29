import { foundationEstimate, aggregateLineItems } from './bom.js';
import { IN_TO_MM, WALL_DEPTH, IWALL_DEPTH } from './constants.js';
import { getModuleBBox } from './geometry.js';
import { computeRegion } from './region.js';
import { generateRoofFraming, generateFloorJoists } from './roof_floor.js';
import { placedWallEntity } from './placement.js';
import { detectRooms, roomNameKey, totalLivingSqFt } from './spatial.js';
import { generateRectShell, generateStarterPlan } from './shells.js';
import { enumerateMembers } from './members.js';

const boardKey = /^(2x\d+)_(\d+)ft$/;
const wall = e => e.kind === 'wall' || e.kind === 'iwall';

export function measurePlan(entities, stories, catalog) {
  const walls = entities.filter(wall);
  const items = aggregateLineItems(walls);
  const missing = [];
  let materials = 0, boards = 0;
  for (const [key, qty] of Object.entries(items)) {
    if (boardKey.test(key)) boards += qty;
    if (Number.isFinite(catalog[key]?.unit_price)) materials += qty * catalog[key].unit_price;
    else missing.push(key);
  }
  return {
    panels: walls.length, boards, missing, materials: Math.round(materials * 100) / 100,
    area: totalLivingSqFt(walls, stories),
  };
}

const FT = 12 * IN_TO_MM;
const rounded = n => Math.round(n * 100) / 100;

export function measureBuild(entities, stories, catalog, project = {}) {
  const base = measurePlan(entities, stories, catalog);
  const lower = computeRegion(entities.filter(e => (e.level || 'L1') === 'L1'));
  const upper = stories === 2 ? computeRegion(entities.filter(e => e.level === 'L2')) : lower;
  const rooms = (stories === 2 ? ['L1','L2'] : ['L1']).flatMap(level =>
    detectRooms(entities,level).map(r => ({ ...r, name: project.roomNames?.[roomNameKey(level,r)] || r.use || '' })));
  const shell = {
    bedrooms: rooms.filter(r => r.reachable && /^bedroom\b/i.test(r.name)).length,
    greenhouse: rooms.some(r => r.reachable && /^greenhouse\b/i.test(r.name)),
    complete: !!(lower.isEnclosed && upper.isEnclosed),
  };
  if (!shell.complete) return { ...base, ...shell };
  const existing = entities.some(e => e.kind === 'foundation');
  const foundation = foundationEstimate(existing ? entities : [...entities, {
    kind:'foundation', params:{ slab_thickness_mm:101.6, beam_w_mm:304.8, beam_d_mm:457.2,
      skirt_depth_mm:project.climate?.frost_mm || 750 },
  }]);
  const roof = generateRoofFraming(upper,0,project.roof);
  const floor = stories === 2 ? generateFloorJoists(lower,entities,0) : null;
  return {
    ...base, ...shell, existing,
    concrete: foundation.concrete_m3, insulation: foundation.eps_sf,
    roofArea: roof.decks.reduce((sum,d) => sum + d.dx*d.dy,0) / FT**2,
    floorArea: floor?.subfloor ? floor.subfloor.dx*floor.subfloor.dy / FT**2 : 0,
    openings: entities.filter(e => wall(e) && !!e.mod.aperture).length,
  };
}

export function estimateWork(plan, settings) {
  const { hours, rate, crew, budget, days, whole } = settings;
  const costs = { walls: plan.materials };
  let labor = plan.panels * hours;
  if (whole && plan.complete) {
    costs.foundation = rounded(plan.concrete * settings.concrete + plan.insulation * settings.insulation);
    costs.roof = rounded(plan.roofArea * settings.roof);
    costs.floor = rounded(plan.floorArea * settings.floor);
    costs.openings = rounded(plan.openings * settings.opening);
    costs.finish = rounded(plan.area * settings.finish);
    costs.growing = plan.greenhouse ? settings.growing : 0;
    costs.site = settings.site;
    labor += plan.area * settings.extraHours;
  }
  labor = rounded(labor);
  costs.labor = rounded(labor * rate);
  const duration = Math.ceil(labor / (8 * crew));
  const total = rounded(Object.values(costs).reduce((a,b) => a+b,0));
  const partial = !!plan.missing.length || (whole && !plan.complete);
  return { ...plan, labor, duration, total, costs, partial,
    fits: !partial && total <= budget && duration <= days &&
      (!settings.beds || plan.bedrooms >= settings.beds) && (!settings.green || plan.greenhouse) };
}

// Additional variants reuse the Eco Home western bedroom block. An optional
// east room has a door and extra window panels for a greenhouse study.
function ecoVariant(widthFt, green) {
  const base = generateStarterPlan('ecohome');
  const entities = generateRectShell({ widthFt, depthFt:24 });
  const W = 4 * FT, D = WALL_DEPTH;
  const partition = widthFt * FT - (widthFt === 28 ? W : 2 * W) - IWALL_DEPTH;
  const limit = green ? partition : widthFt * FT - D;
  const windowMod = entities.find(e => e.mod.aperture?.type === 'window').mod;
  if (widthFt === 28) {
    // Place the entry clear of the bedroom divider. Move the two eastern
    // windows into the narrower greenhouse bay.
    for (const dir of ['north','south']) {
      const run = entities.filter(e => e.dir === dir);
      [run[5].mod, run[6].mod] = [run[6].mod, run[5].mod];
      if (dir === 'south') [run[3].mod, run[4].mod] = [run[4].mod, run[3].mod];
    }
  }
  const contact = (x,y) => {
    const host = entities.find(w => {
      if (w.kind !== 'wall') return false;
      const {w:width,h} = getModuleBBox(w.mod,w.dir);
      return w.x_mm - 1 <= x && w.x_mm + width + 1 >= x && w.y_mm - 1 <= y && w.y_mm + h + 1 >= y;
    });
    if (!host) throw Error('No exterior host for starter partition.');
    return { target_id:host.id, blocking:'T', contact_x_mm:rounded(x), contact_y_mm:rounded(y) };
  };
  const inside = base.entities.filter(e => e.kind !== 'wall');
  for (const e of inside) {
    if (e.kind === 'fixture' && e.x_mm + e.mod.width_mm > limit) continue;
    if (e.fixtureType === 'sofa') e.y_mm = 3750;
    if (e.kind === 'iwall') {
      e.connections = e.connections.map(c => contact(c.contact_x_mm,c.contact_y_mm));
    }
    entities.push(e);
  }
  if (green) {
    for (const e of entities.filter(e => e.kind === 'wall' && e.dir === 'east')) e.mod = windowMod;
    const plain = inside.find(e => e.kind === 'iwall' && !e.mod.aperture).mod;
    const door = inside.find(e => e.kind === 'iwall' && e.mod.aperture).mod;
    for (let r=0; r<6; r++) {
      entities.push(placedWallEntity({ mod:r === 4 ? door : plain, system:'seh', dir:'east',
        x_mm:rounded(partition), y_mm:rounded(D + r*W), id:'grow_' + r,
        connections:r === 0 || r === 5 ? [contact(partition + IWALL_DEPTH/2, D + (r ? 6*W : 0))] : [],
      }));
    }
  }
  const roomNames = {};
  for (const rm of detectRooms(entities,'L1')) {
    roomNames[roomNameKey('L1',rm)] = green && rm.cx_mm > partition ? 'Greenhouse' :
      rm.cx_mm < D+3*W ? (rm.cy_mm < D+3*W ? 'Bedroom 1' : 'Bedroom 2') : 'Living / Kitchen';
  }
  return { entities, roomNames, stories:1 };
}

export function parseBrief(brief) {
  const words = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
  const text = brief.toLowerCase().replace(/(\d),(?=\d{3})/g,'$1')
    .replace(/\b[a-z]+\b/g, w => words.includes(w) ? String(words.indexOf(w)) : w);
  const result = {};
  const price = text.match(/(?:\$|budget(?: of)?\s*)\s*(\d+(?:\.\d+)?)\s*(k\b)?/);
  const crew = text.match(/(\d+)\s*(?:volunteers?|workers?|builders?|people|crew)/);
  const beds = text.match(/(\d+)[ -]*(?:bedrooms?|beds?|br)\b/);
  const time = text.match(/(\d+)[ -]*(days?|weeks?)\b/);
  if (price) result.budget = Number(price[1]) * (price[2] ? 1000 : 1);
  if (crew) result.crew = Number(crew[1]);
  if (beds) result.beds = Number(beds[1]);
  if (time) result.days = Number(time[1]) * (time[2].startsWith('week') ? 5 : 1);
  if (/\bgreenhouse\b/.test(text)) result.green = /\b(no|without)( a)? greenhouse\b/.test(text) ? 0 : 1;
  return result;
}

// Evaluate the actual generated geometry and catalog once per planner session.
export function starters(catalog, project = {}) {
  const choices = [
    ['cabin', 'Studio'], ['ecohome', '2-bedroom'], ['seh4_2story', 'Two-story'],
    ...[36,40].map(w => ['eco-wide', w + ' ft · 2 bedrooms', w]),
    ...[28,32,36,40].map(w => ['eco-grow', w + ' ft · 2 beds + grow', w]),
    ...[12,16,20,24,28,32,36,40,44,48,52,56,60,64].flatMap(w =>
      [w, w - 8].filter(d => d >= 12).map(d => ['custom', w + ' × ' + d + ' ft shell', w, d])),
  ];
  return choices.map(([id, name, widthFt, depthFt]) => {
    const plan = id.startsWith('eco-') ? ecoVariant(widthFt, id === 'eco-grow') : generateStarterPlan(id, { widthFt, depthFt });
    return { id, name, plan, metrics: measureBuild(plan.entities, plan.stories, catalog, {...project, roomNames:plan.roomNames}) };
  });
}

export function matches(choices, settings, type) {
  return choices.filter(c => type === 'all' || (type === 'plans' ? c.id !== 'custom' : c.id === 'custom'))
    .filter(c => settings.green ? c.id === 'eco-grow' : c.id !== 'eco-grow')
    .map(c => ({ ...c, work: estimateWork(c.metrics, settings) }))
    .filter(c => c.work.fits)
    .sort((a, b) => b.work.area - a.work.area || a.work.total - b.work.total)
    .slice(0, 3);
}

// Pool cuts across panels. Prefer the tightest open board, otherwise try
// lengthening an existing board if its added cost beats a separate purchase.
export function poolCuts(entities, catalog) {
  const stock = new Map();
  for (const [key, item] of Object.entries(catalog)) {
    const m = key.match(boardKey);
    if (!m || !Number.isFinite(item.unit_price)) continue;
    if (!stock.has(m[1])) stock.set(m[1], []);
    stock.get(m[1]).push({ length: Number(m[2]) * 12, price: item.unit_price });
  }
  const groups = new Map();
  for (const e of entities.filter(wall)) {
    for (const member of enumerateMembers(e.mod)) {
      if (member.role === 'sheathing') continue;
      if (!groups.has(member.nominal)) groups.set(member.nominal, []);
      for (let i = 0; i < (member.plies || 1); i++) {
        groups.get(member.nominal).push(member.length_mm / IN_TO_MM);
      }
    }
  }
  const boards = [];
  for (const [nominal, cuts] of groups) {
    const options = (stock.get(nominal) || []).sort((a, b) => a.price - b.price);
    const bins = [];
    for (const cut of cuts.sort((a, b) => b - a)) {
      const fresh = options.find(o => o.length + 1e-6 >= cut);
      if (!fresh) return { error: 'No priced stock covers every ' + nominal + ' cut.' };
      let best = { cost: fresh.price, left: fresh.length - cut, stock: fresh };
      for (const bin of bins) {
        const used = bin.used + 0.125 + cut;
        const size = options.find(o => o.length + 1e-6 >= used);
        if (!size) continue;
        const cost = size.price - bin.price, left = size.length - used;
        if (cost < best.cost || (cost === best.cost && left < best.left)) {
          best = { cost, left, stock: size, bin };
        }
      }
      const board = best.bin || { nominal, cuts: [] };
      if (!best.bin) bins.push(board);
      board.cuts.push(cut);
      Object.assign(board, best.stock, { used: best.stock.length - best.left });
    }
    boards.push(...bins);
  }
  return { boards, left: boards.reduce((s,b) => s + b.length - b.used, 0),
    cost: boards.reduce((s,b) => s + b.price, 0) };
}
