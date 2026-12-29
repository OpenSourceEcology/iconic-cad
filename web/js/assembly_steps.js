// =====================================================
// ASSEMBLY STEPS — PURE 0% -> 100% wall panel build sequence stages.
// DOM-free and Three.js-free so it can be unit-tested directly in Node.
// =====================================================
import { enumerateMembers } from './members.js';
import { isManifestSystem } from './systems.js';

export const ASSEMBLY_STAGE_DEFS = [
  {
    id: 'bottom_plate',
    title: 'Bottom Plate',
    why: 'Anchors the panel to the subfloor or slab and lays out every stud center on 16″ or 24″ marks.',
    match: (m) => m.role === 'bottom_plate',
  },
  {
    id: 'studs',
    title: 'Full Studs',
    why: 'Carry vertical roof and second-story gravity loads straight down to the foundation.',
    match: (m) => ['stud', 'flat_stud', 'short_stud', 'upper_stud'].includes(m.role),
  },
  {
    id: 'opening_frame',
    title: 'Kings, Jacks & Sill',
    why: 'Frame the rough opening and transfer header loads around windows and doors so glass never bears weight.',
    match: (m) => ['king', 'jack', 'sill', 'subheader', 'sill_block', 'block', 'lower_cripple', 'top_cripple'].includes(m.role),
  },
  {
    id: 'header',
    title: 'Structural Header',
    why: 'Acts as a mini-beam bridging across the rough opening into the jack studs on each side.',
    match: (m) => m.role === 'header',
  },
  {
    id: 'top_plates',
    title: 'Top Plates',
    why: 'Tie every stud together at the top and overlap adjacent panels to lock the house into a rigid box.',
    match: (m) => m.role.includes('top_plate') || (m.role.includes('plate') && m.role !== 'bottom_plate'),
  },
  {
    id: 'sheathing',
    title: 'OSB Sheathing',
    why: 'Creates a structural shear diaphragm that keeps the wall square against wind and racking.',
    match: (m) => m.role === 'sheathing',
  },
  {
    id: 'fasteners',
    title: 'Fasteners & Glazing',
    why: '16d framing nails at plates and 8d sheathing nails (6″ edges / 12″ field) lock the whole panel rigid.',
    match: () => false,
  },
];

export function buildAssemblySteps(mod) {
  if (!mod || isManifestSystem(mod.system) || mod.fixture) return [];
  const members = enumerateMembers(mod);
  const steps = [];
  for (const def of ASSEMBLY_STAGE_DEFS) {
    if (def.id === 'fasteners') {
      steps.push({ id: def.id, title: def.title, why: def.why, members: [], isFastenerStage: true });
      continue;
    }
    const matched = members.filter(def.match);
    if (matched.length > 0) {
      steps.push({ id: def.id, title: def.title, why: def.why, members: matched });
    }
  }
  return steps;
}
