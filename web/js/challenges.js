// =====================================================
// CHALLENGES & LIVE MISSIONS — "Fix the Flawed Design" challenges,
// live auto-checking mission checklists, and one-click handoff to Village.
// Pure challenge builders + evaluation helpers are DOM-free and unit-testable.
// =====================================================
import { ALL_MODULES, IN_TO_MM, WALL_DEPTH } from './constants.js';
import { generateRectShell } from './shells.js';
import { placedWallEntity } from './placement.js';
import { analyzeDesign, solarEstimate, southWallDir } from './advisor.js';
import { detectRooms } from './spatial.js';
import { computeRegion } from './region.js';
import { esc } from './designs.js';

const PANEL_4FT_MM = 4 * 12 * IN_TO_MM;

function lookupMod(id) {
  return ALL_MODULES.find(m => m.id === id) || null;
}

export const FLAW_CHALLENGES = [
  {
    id: 'open_shell',
    title: 'Fix the Open Shell',
    badge: 'Structural',
    summary: 'This 16′×16′ cabin has missing exterior wall panels and no south window. Close the shell and add daylight.',
    buildData() {
      const entities = generateRectShell({ widthFt: 16, depthFt: 16, withOpenings: false });
      // Remove one south panel (creating a glaring open-shell flaw) and keep zero doors/windows
      const southIdx = entities.findIndex(e => e.dir === 'south');
      if (southIdx >= 0) entities.splice(southIdx, 1);
      return {
        version: 2,
        units: 'mm',
        levels: [{ id: 'L1', name: 'Level 1', z_mm: 0 }],
        activeLevel: 'L1',
        project: {
          name: 'Challenge: Open Shell',
          challenge: 'open_shell',
          system: 'seh',
          stories: 1,
          northDeg: 0,
          climate: { iecc_zone: 5, frost_mm: 750, snow_psf: 30, wind_mph: 115, seismic_class: 'B' },
        },
        entities: entities.map(({ mod, dir, ...e }) => ({ ...e, module: mod.id, direction: dir })),
      };
    },
    evaluate(entities, project = {}) {
      const extL1 = entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
      const region = computeRegion(extL1);
      const solar = solarEstimate(entities, region, project.northDeg || 0);
      const hasDoor = extL1.some(e => ['door', 'double_door', 'sliding'].includes(e.mod?.aperture?.type));
      return [
        { id: 'close_shell', label: 'Close a 4-wall shell', done: !!region.isEnclosed, hint: 'Place a 4′ exterior wall in the amber gap on the south run.' },
        { id: 'add_door', label: 'Add an exterior entry door', done: hasDoor, hint: 'Pick a Door module from the Doors tab and click an exterior wall to swap it.' },
        { id: 'south_win', label: 'Add a south-facing window', done: (solar?.southWindows || 0) >= 1, hint: 'Pick a Window module and swap it onto the bottom (south) wall.' },
      ];
    },
  },
  {
    id: 'no_egress',
    title: 'Fix Missing Daylight & Egress',
    badge: 'Code & Solar',
    summary: 'This enclosed 20′×16′ box has zero windows and no entry door. Swap panels to make it livable and solar-ready.',
    buildData() {
      const entities = generateRectShell({ widthFt: 20, depthFt: 16, withOpenings: false });
      return {
        version: 2,
        units: 'mm',
        levels: [{ id: 'L1', name: 'Level 1', z_mm: 0 }],
        activeLevel: 'L1',
        project: {
          name: 'Challenge: Missing Egress',
          challenge: 'no_egress',
          system: 'seh',
          stories: 1,
          northDeg: 0,
          climate: { iecc_zone: 5, frost_mm: 750, snow_psf: 30, wind_mph: 115, seismic_class: 'B' },
        },
        entities: entities.map(({ mod, dir, ...e }) => ({ ...e, module: mod.id, direction: dir })),
      };
    },
    evaluate(entities, project = {}) {
      const extL1 = entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
      const region = computeRegion(extL1);
      const solar = solarEstimate(entities, region, project.northDeg || 0);
      const hasDoor = extL1.some(e => ['door', 'double_door', 'sliding'].includes(e.mod?.aperture?.type));
      return [
        { id: 'shell_ok', label: 'Keep 4-wall shell enclosed', done: !!region.isEnclosed, hint: 'Ensure all 4 exterior walls remain connected.' },
        { id: 'entry_door', label: 'Swap a wall for an entry door', done: hasDoor, hint: 'Open the Doors tab, pick a Door, and click any exterior 4′ wall.' },
        { id: 'two_windows', label: 'Add at least 2 windows', done: (solar?.totalWindows || 0) >= 2, hint: 'Open the Windows tab and swap 2 exterior walls for windows.' },
        { id: 'south_solar', label: 'Place 1+ window facing South', done: (solar?.southWindows || 0) >= 1, hint: 'Place at least one window on the south wall for passive solar gain.' },
      ];
    },
  },
  {
    id: 'trapped_room',
    title: 'Fix Trapped Room & Mixed Framing',
    badge: 'Framing QA',
    summary: 'An interior partition splits the house with no interior door, and exterior studs mix 16″ & 24″ OC.',
    buildData() {
      const wall16 = lookupMod('wall_4x8_2x6_16oc');
      const wall24 = lookupMod('wall_4x8_2x6_24oc');
      const iWall = lookupMod('iwall_4x8_2x4_16oc');
      const entities = generateRectShell({ widthFt: 20, depthFt: 16, withOpenings: true, wallMod: wall16 });
      // Introduce a 24" OC exterior panel mismatch on the first plain north wall
      const plainNorth = entities.find(e => e.dir === 'north' && !e.mod.aperture);
      if (plainNorth && wall24) plainNorth.mod = wall24;
      // Add an interior partition running north-to-south with no interior door
      if (iWall) {
        const partX = Math.round(2 * PANEL_4FT_MM * 100) / 100;
        const plainNorthHost = entities.find(e => e.dir === 'north' && Math.abs(e.x_mm - partX) < 1);
        for (let r = 0; r < 4; r++) {
          entities.push(placedWallEntity({
            mod: iWall,
            system: 'seh',
            dir: 'east',
            x_mm: partX,
            y_mm: Math.round((WALL_DEPTH + r * PANEL_4FT_MM) * 100) / 100,
            level: 'L1',
            layer: 'structural',
            id: `iwall_flaw_${r}`,
            connections: r === 0 ? [{ target_id: plainNorthHost.id, blocking: 'T',
              contact_x_mm: partX + iWall.depth_mm / 2, contact_y_mm: WALL_DEPTH }] : [],
            props: {},
          }));
        }
      }
      return {
        version: 2,
        units: 'mm',
        levels: [{ id: 'L1', name: 'Level 1', z_mm: 0 }],
        activeLevel: 'L1',
        project: {
          name: 'Challenge: Framing QA',
          challenge: 'trapped_room',
          system: 'seh',
          stories: 1,
          northDeg: 0,
          climate: { iecc_zone: 5, frost_mm: 750, snow_psf: 30, wind_mph: 115, seismic_class: 'B' },
        },
        entities: entities.map(({ mod, dir, ...e }) => ({ ...e, module: mod.id, direction: dir })),
      };
    },
    evaluate(entities, project = {}) {
      const checks = analyzeDesign(entities, project);
      const hasMixed = checks.some(c => c.code === 'mixed_oc');
      const rooms = detectRooms(entities);
      const linked = rooms.length >= 2 && rooms.every(r => r.reachable) && rooms.some(r => r.neighbors.length);
      const hasErrors = checks.some(c => c.severity === 'error');
      const hasWarnings = checks.some(c => c.severity === 'warn');
      return [
        { id: 'fix_oc', label: 'Standardize exterior stud spacing', done: !hasMixed && entities.some(e => e.kind === 'wall' && !e.mod.aperture && e.mod.stud_spacing_mm), hint: 'Swap the 24″ OC north exterior panel back to 16″ OC.' },
        { id: 'fix_idoor', label: 'Add an interior door between rooms', done: !!linked, hint: 'Open Interior tab, pick Int Door, and click a partition panel.' },
        { id: 'zero_issues', label: 'Pass all Design Advisor checks', done: !hasErrors && !hasWarnings && checks.length > 0, hint: 'Check BOM/Design Advisor for any remaining warnings.' },
      ];
    },
  },
];

export function findFlawChallenge(id) {
  return FLAW_CHALLENGES.find(c => c.id === id) || null;
}

export function evaluateFreeMission(entities, project = {}) {
  const extL1 = entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
  const region = computeRegion(extL1);
  const solar = solarEstimate(entities, region, project.northDeg || 0);
  const hasDoor = extL1.some(e => ['door', 'double_door', 'sliding'].includes(e.mod?.aperture?.type));
  const hasFoundation = entities.some(e => e.kind === 'foundation');
  const hasFixtures = entities.some(e => e.kind === 'fixture');
  return [
    { id: 'shell', label: 'Close a 4-wall shell', done: !!region.isEnclosed, hint: 'Connect exterior walls into a closed perimeter.' },
    { id: 'door', label: 'Include an entry door', done: hasDoor, hint: 'Swap any exterior 4′ wall for a Door from the Doors tab.' },
    { id: 'south_win', label: 'Add south-facing passive solar window(s)', done: (solar?.southWindows || 0) >= 1, hint: `Place a Window on the ${southWallDir(project.northDeg)} plan edge facing true south.` },
    { id: 'interior', label: 'Furnish rooms with fixtures', done: hasFixtures, hint: 'Add kitchen, bath, or bed fixtures from the Fixtures tab.' },
    { id: 'foundation', label: 'Generate foundation', done: hasFoundation, hint: 'Click NEXT TRADE → at the bottom to generate your foundation and enter 3D Preview.' },
  ];
}

// Compute the target village.html URL for seamless handoff
export function resolveVillageUrl(search = globalThis.location?.search || '', href = globalThis.location?.href || '') {
  try {
    const params = new URLSearchParams(search);
    const explicit = params.get('villageUrl');
    if (explicit) return explicit;
  } catch { /* ignore */ }
  if (href.startsWith('http://localhost') || href.startsWith('http://127.0.0.1')) {
    return 'http://127.0.0.1:4173/village.html';
  }
  return 'https://opensourceecology.github.io/iconic-tutor/village.html';
}

// ---- Live Mission HUD (DOM wiring) ----
let _activeChallenge = null;
let _hudCollapsed = false;

export function setActiveChallenge(id) {
  _activeChallenge = findFlawChallenge(id);
}

export function getActiveChallenge() {
  return _activeChallenge;
}

export function missionPassed(entities, project) {
  return (_activeChallenge ? _activeChallenge.evaluate : evaluateFreeMission)(entities, project).every(item => item.done);
}

export function renderMissionHud(entities, project, onPlaceInVillage, coach) {
  const hud = document.getElementById('mission-hud');
  if (!hud) return;
  const items = _activeChallenge
    ? _activeChallenge.evaluate(entities, project)
    : evaluateFreeMission(entities, project);
  const doneCount = items.filter(i => i.done).length;
  const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  const allDone = items.length > 0 && doneCount === items.length;
  const nextTodo = items.find(i => !i.done);
  const title = _activeChallenge ? `CHALLENGE: ${_activeChallenge.title}` : 'ECO-HOME MISSION';

  hud.innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:${_hudCollapsed ? '0' : '6px'};">` +
      `<strong style="font-size:10px;letter-spacing:0.7px;color:${allDone ? '#81c784' : '#ffd54f'};">${esc(title)}</strong>` +
      `<div style="display:flex;align-items:center;gap:6px;">` +
        `<span style="font-size:10px;color:#9fd8ff;font-weight:bold;">${pct}%</span>` +
        `<button type="button" id="mission-hud-toggle" aria-label="Mission details" aria-expanded="${!_hudCollapsed}" style="background:none;border:none;color:#9ab;cursor:pointer;font-size:11px;padding:0 2px;">${_hudCollapsed ? '▾' : '▴'}</button>` +
      `</div>` +
    `</div>` +
    (_hudCollapsed ? '' : (
      `<div style="height:5px;background:#1c2d4a;border-radius:99px;overflow:hidden;margin-bottom:6px;">` +
        `<div style="height:100%;width:${pct}%;background:${allDone ? '#66bb6a' : '#4fc3f7'};transition:width 0.25s ease;"></div>` +
      `</div>` +
      (_activeChallenge ? `<div style="font-size:10px;color:#9ab;margin-bottom:5px;line-height:1.35;">${esc(_activeChallenge.summary)}</div>` : '') +
      `<ul style="list-style:none;margin:0;padding:0;font-size:11px;line-height:1.55;">` +
        items.map(i =>
          `<li style="color:${i.done ? '#a5d6a7' : '#e0eaf5'};">${i.done ? '✓' : '○'} ${esc(i.label)}</li>`
        ).join('') +
      `</ul>` +
      (nextTodo?.hint
        ? `<div style="margin-top:6px;padding:5px 7px;background:#11223d;border-left:2px solid #ffd54f;border-radius:3px;font-size:10px;line-height:1.4;color:#ffe69b;">💡 ${esc(nextTodo.hint)}</div>`
        : '') +
      (allDone
        ? `<button type="button" id="mission-handoff-village" style="margin-top:7px;width:100%;padding:6px 8px;background:#2e7d32;border:1px solid #66bb6a;border-radius:4px;color:#fff;font-size:10px;font-weight:bold;cursor:pointer;font-family:'Space Mono',monospace;">✓ Mission Complete! Place in Village ↗</button>`
        : '')
    ));
  if (nextTodo && !_hudCollapsed) coach?.(hud, nextTodo.id);
  if (!_hudCollapsed) {
    const base = new URL(resolveVillageUrl(), location.href);
    if (['http:', 'https:'].includes(base.protocol)) {
      const guide = document.createElement('a');
      const panels = entities.filter(e => ['wall','iwall'].includes(e.kind)).length;
      guide.href = new URL('academy.html#guide=' + (nextTodo?.id || 'complete') + '&panels=' + panels, base).href;
      guide.textContent = 'Ask Tutor ↗';
      guide.style.cssText = 'display:inline-block;font-size:11px;color:#9fd8ff;margin:7px 0 0 5px';
      guide.target = '_blank';
      guide.rel = 'noopener';
      hud.append(guide);
    }
  }
  hud.style.display = (entities.length > 0 || _activeChallenge) ? 'block' : 'none';
  document.getElementById('mission-hud-toggle')?.addEventListener('click', () => {
    document.getElementById('mission-hud')?.querySelector('.repair-action + .repair-action')?.click();
    _hudCollapsed = !_hudCollapsed;
    renderMissionHud(entities, project, onPlaceInVillage, coach);
  });
  if (allDone && onPlaceInVillage) {
    document.getElementById('mission-handoff-village')?.addEventListener('click', onPlaceInVillage);
  }
}
