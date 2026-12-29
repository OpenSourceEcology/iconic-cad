// =====================================================
// RENDER 2D — the plan canvas. draw2d() is the hot path (runs on every
// mousemove) so it does ONLY 2D work: no 3D rebuild, no BOM string build.
// Those are driven by model changes in app.js instead.
// =====================================================
import { doc, ui, view } from './state.js';
import { paintReference } from './reference.js';
import { mmToPx } from './view.js';
import { isHorizontal, getModuleBBox, getPortPositions } from './geometry.js';
import { IN_TO_MM, APERTURE_GAP } from './constants.js';
import { regionForLevel } from './region.js';
import { moduleGridMM } from './systems.js';
import { entityPlanRect } from './plan_rects.js';
import { footprintDimensions, openEndpointsForLevel, roomsForLevel, roomNameKey, fmtFtIn } from './spatial.js';
import { ownerInitials, ownerColor } from './designs.js';

const canvas = document.getElementById('design-canvas');
const ctx = canvas.getContext('2d');
const wrap = document.getElementById('canvas-wrap');

export function resizeCanvas() {
  // While #canvas-wrap is hidden (Foundation/3D trades set display:none) its
  // clientWidth/Height are 0. A window-resize firing then would zero the canvas
  // and blank the Framing review on return — so skip. switchTab('2d') re-runs
  // this once the wrapper is visible again. Returns whether a resize happened.
  if (!wrap.clientWidth || !wrap.clientHeight) return false;
  canvas.width = wrap.clientWidth;
  canvas.height = wrap.clientHeight;
  draw2d();
  return true;
}

// =====================================================
// APERTURE PLAN SILHOUETTE (top-down floor-plan symbol)
// =====================================================
function drawAperturePlan(p, px, py, pw, ph) {
  const a = p.mod.aperture;
  const horiz = isHorizontal(p.dir);
  const roW = mmToPx(a.ro_w_in * IN_TO_MM);
  const runLen = horiz ? pw : ph;
  const crossLen = horiz ? ph : pw;
  const a0 = (runLen - roW) / 2;
  const a1 = a0 + roW;

  const T = (along, cross) => horiz
    ? { x: px + along, y: py + cross }
    : { x: px + cross, y: py + along };

  const extAtZero =
    p.dir === 'north' ? true  :
    p.dir === 'west'  ? true  :
    false;
  const intCross = extAtZero ? crossLen : 0;
  const extCross = extAtZero ? 0 : crossLen;

  const swingCross = (a.swing === 'out') ? intCross : extCross;
  const leafColor = p.mod.interior ? '#bb86fc' : '#4fc3f7';

  ctx.save();
  ctx.lineWidth = 1.5;

  const clearOpening = () => {
    const c0 = T(a0, 0), c1 = T(a1, crossLen);
    ctx.fillStyle = APERTURE_GAP;
    ctx.fillRect(Math.min(c0.x, c1.x), Math.min(c0.y, c1.y),
                 Math.abs(c1.x - c0.x), Math.abs(c1.y - c0.y));
  };
  const jambTicks = () => {
    ctx.strokeStyle = '#4fc3f7';
    for (const j of [a0, a1]) {
      const t0 = T(j, 0), t1 = T(j, crossLen);
      ctx.beginPath(); ctx.moveTo(t0.x, t0.y); ctx.lineTo(t1.x, t1.y); ctx.stroke();
    }
  };
  const drawLeaf = (hingeAlong, openAlong, radius) => {
    const sign = swingCross === 0 ? 1 : -1;
    const hinge = T(hingeAlong, swingCross);
    const leafEnd = T(hingeAlong, swingCross + sign * radius);
    const open = T(openAlong, swingCross);
    ctx.strokeStyle = leafColor;
    ctx.beginPath(); ctx.moveTo(hinge.x, hinge.y); ctx.lineTo(leafEnd.x, leafEnd.y); ctx.stroke();
    const aS = Math.atan2(leafEnd.y - hinge.y, leafEnd.x - hinge.x);
    const aO = Math.atan2(open.y - hinge.y, open.x - hinge.x);
    ctx.strokeStyle = 'rgba(120,160,200,0.5)';
    ctx.beginPath(); ctx.arc(hinge.x, hinge.y, radius, aS, aO, leafSweepCCW(aS, aO)); ctx.stroke();
  };

  if (a.type === 'door') {
    clearOpening();
    drawLeaf(a0, a1, roW);
  } else if (a.type === 'double_door') {
    clearOpening();
    const mid = (a0 + a1) / 2;
    drawLeaf(a0, mid, roW / 2);
    drawLeaf(a1, mid, roW / 2);
  } else if (a.type === 'sliding') {
    clearOpening();
    const mid = (a0 + a1) / 2;
    const near = crossLen * 0.35, far = crossLen * 0.65;
    ctx.strokeStyle = leafColor; ctx.lineWidth = 2.5;
    let s = T(a0, near), e = T(mid + roW * 0.05, near);
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(e.x, e.y); ctx.stroke();
    s = T(mid - roW * 0.05, far); e = T(a1, far);
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(e.x, e.y); ctx.stroke();
    ctx.lineWidth = 1.5;
  } else if (a.type === 'garage') {
    clearOpening();
    ctx.strokeStyle = leafColor;
    const n = 4;
    for (let i = 1; i < n; i++) {
      const c = crossLen * (i / n);
      const s = T(a0, c), e = T(a1, c);
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(e.x, e.y); ctx.stroke();
    }
    jambTicks();
  } else {
    const gInset = crossLen * 0.34;
    const g1a = T(a0, gInset), g1b = T(a1, gInset);
    const g2a = T(a0, crossLen - gInset), g2b = T(a1, crossLen - gInset);
    ctx.strokeStyle = '#9fd8ff';
    ctx.beginPath(); ctx.moveTo(g1a.x, g1a.y); ctx.lineTo(g1b.x, g1b.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(g2a.x, g2a.y); ctx.lineTo(g2b.x, g2b.y); ctx.stroke();
    jambTicks();
  }
  ctx.restore();
}

// Pick the short arc direction between two angles for the door swing.
function leafSweepCCW(a0, a1) {
  let d = a1 - a0;
  while (d <= -Math.PI) d += 2 * Math.PI;
  while (d > Math.PI) d -= 2 * Math.PI;
  return d < 0;
}

// Faint, non-interactive footprint of an L1 wall, shown under the L2 plan as a
// ghost (not selectable / not eraseable while on L2 — §4).
function drawGhost(p) {
  const r = entityPlanRect(p);
  const px = view.offsetX + mmToPx(r.x0);
  const py = view.offsetY + mmToPx(r.y0);
  const pw = mmToPx(r.w_mm), ph = mmToPx(r.h_mm);
  ctx.save();
  ctx.fillStyle = 'rgba(120,140,170,0.10)';
  ctx.strokeStyle = 'rgba(120,150,190,0.35)';
  ctx.lineWidth = 1;
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeRect(px, py, pw, ph);
  ctx.restore();
}

export function draw2d() {
  const placed = doc.entities;
  const onL2 = doc.activeLevel === 'L2';
  // Only the active level's entities are drawn solid + interactive; other levels
  // appear (if at all) as ghosts. New placements land on doc.activeLevel.
  // Foundation entities are derived 3D-only objects with no module / 2D symbol —
  // never drawn on the build grid.
  const activeEnts = placed.filter(p => p.level === doc.activeLevel && p.kind !== 'foundation');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Background grid
  ctx.strokeStyle = '#252540';
  ctx.lineWidth = 1;
  const gridPx = mmToPx(moduleGridMM());
  for (let x = view.offsetX % gridPx; x < canvas.width; x += gridPx) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
  }
  for (let y = view.offsetY % gridPx; y < canvas.height; y += gridPx) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
  }

  paintReference(ctx, view, doc);

  // On L2: the L1 build region (gray filled standin) under faint L1 ghosts.
  if (onL2) {
    const region = regionForLevel('L1');
    ctx.fillStyle = 'rgba(150,156,172,0.18)';
    for (const r of region.rects) {
      ctx.fillRect(view.offsetX + mmToPx(r.x_mm), view.offsetY + mmToPx(r.y_mm),
                   mmToPx(r.w_mm), mmToPx(r.h_mm));
    }
    for (const p of placed) if (p.level === 'L1' && p.kind !== 'foundation') drawGhost(p);
  }

  // Subtle enclosed-floor tint on the active level when shell is closed.
  const activeRegion = regionForLevel(doc.activeLevel);
  if (activeRegion.isEnclosed) {
    ctx.fillStyle = 'rgba(67, 160, 71, 0.08)';
    for (const r of activeRegion.rects) {
      ctx.fillRect(view.offsetX + mmToPx(r.x_mm), view.offsetY + mmToPx(r.y_mm),
                   mmToPx(r.w_mm), mmToPx(r.h_mm));
    }
  }

  // Draw active-level modules (walls + interior fixtures)
  activeEnts.forEach((p) => {
    if (p.kind === 'fixture') {
      const bb = getModuleBBox(p.mod, p.dir);
      const px = view.offsetX + mmToPx(p.x_mm);
      const py = view.offsetY + mmToPx(p.y_mm);
      const pw = mmToPx(bb.w), ph = mmToPx(bb.h);
      const col = p.mod.color || '#ffb300';
      ctx.save();
      ctx.fillStyle = col + '26';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 3]);
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeRect(px, py, pw, ph);
      ctx.setLineDash([]);
      // Draw stair treads for stairs fixture
      if (p.fixtureType === 'stairs') {
        ctx.strokeStyle = col + '88';
        ctx.lineWidth = 1;
        const steps = 10;
        const vertical = ph >= pw;
        for (let s = 1; s < steps; s++) {
          ctx.beginPath();
          if (vertical) {
            ctx.moveTo(px, py + ph * (s / steps));
            ctx.lineTo(px + pw, py + ph * (s / steps));
          } else {
            ctx.moveTo(px + pw * (s / steps), py);
            ctx.lineTo(px + pw * (s / steps), py + ph);
          }
          ctx.stroke();
        }
      }
      ctx.fillStyle = col;
      ctx.font = 'bold 10px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.mod.short || p.mod.label, px + pw / 2, py + ph / 2);
      ctx.restore();
      return;
    }

    const r = entityPlanRect(p);
    const px = view.offsetX + mmToPx(r.x0);
    const py = view.offsetY + mmToPx(r.y0);
    const pw = mmToPx(r.w_mm);
    const ph = mmToPx(r.h_mm);

    const dimmed = !!(ui.claimFilter && p.owner !== ui.claimFilter);
    const isInt = p.mod.interior;
    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.28;
    ctx.fillStyle = isInt ? '#3a2a4c' : '#2a3a5c';
    ctx.strokeStyle = isInt ? '#bb86fc' : '#4fc3f7';
    ctx.lineWidth = (ui.claimFilter && p.owner === ui.claimFilter) ? 2.5 : 1.5;
    ctx.fillRect(px, py, pw, ph);
    if (isInt) ctx.setLineDash([4, 3]);
    ctx.strokeRect(px, py, pw, ph);
    ctx.setLineDash([]);

    // Direction indicator (darkened side = OSB/exterior) — skip for interior walls
    if (!isInt) {
      ctx.fillStyle = 'rgba(79, 195, 247, 0.3)';
      const d = mmToPx(p.mod.depth_mm) * 0.3;
      if (p.dir === 'north') ctx.fillRect(px, py, pw, d);
      else if (p.dir === 'south') ctx.fillRect(px, py + ph - d, pw, d);
      else if (p.dir === 'west') ctx.fillRect(px, py, d, ph);
      else if (p.dir === 'east') ctx.fillRect(px + pw - d, py, d, ph);
    }

    // Subtle framing stud-bay ticks when zoomed in on plain walls
    if (!p.mod.aperture && view.zoom >= 0.2 && p.mod.stud_spacing_mm) {
      const ocPx = mmToPx(p.mod.stud_spacing_mm);
      const horiz = isHorizontal(p.dir);
      ctx.strokeStyle = isInt ? 'rgba(187,134,252,0.32)' : 'rgba(222,176,104,0.38)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (horiz) {
        for (let sx = px + ocPx; sx < px + pw - 2; sx += ocPx) {
          ctx.moveTo(sx, py + 2); ctx.lineTo(sx, py + ph - 2);
        }
      } else {
        for (let sy = py + ocPx; sy < py + ph - 2; sy += ocPx) {
          ctx.moveTo(px + 2, sy); ctx.lineTo(px + pw - 2, sy);
        }
      }
      ctx.stroke();
    }

    // Aperture plan symbol (window / door)
    if (p.mod.aperture) drawAperturePlan(p, px, py, pw, ph);

    // Direction label
    ctx.fillStyle = isInt ? '#bb86fc' : '#cfe8ff';
    if (p.mod.aperture) {
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(p.dir[0].toUpperCase(), px + 3, py + 3);
      ctx.textBaseline = 'alphabetic';
    } else {
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isInt ? 'I' : p.dir[0].toUpperCase(), px + pw/2, py + ph/2 + 4);
    }

    // Blocking markers for interior wall connections
    if (p.connections) {
      for (const conn of p.connections) {
        let mx = view.offsetX + mmToPx(conn.contact_x_mm);
        let my = view.offsetY + mmToPx(conn.contact_y_mm);
        const target = placed.find(q => q.id === conn.target_id);
        if (target) {
          const tbb = getModuleBBox(target.mod, target.dir);
          const pad = 14;
          if (target.dir === 'north') my -= mmToPx(tbb.h) + pad;
          else if (target.dir === 'south') my += mmToPx(tbb.h) + pad;
          else if (target.dir === 'east') mx += mmToPx(tbb.w) + pad;
          else if (target.dir === 'west') mx -= mmToPx(tbb.w) + pad;
        }
        ctx.fillStyle = conn.blocking === 'T' ? '#f57c00' : (conn.blocking === 'C2' ? '#1976d2' : '#1565c0');
        ctx.beginPath();
        ctx.arc(mx, my, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(conn.blocking, mx, my + 3);
      }
    }

    // Draw ports
    const ports = getPortPositions(p.mod, p.dir);
    ports.forEach(port => {
      const ppx = px + mmToPx(port.x);
      const ppy = py + mmToPx(port.y);
      ctx.fillStyle = '#4fc3f7';
      ctx.beginPath();
      ctx.arc(ppx, ppy, 3, 0, Math.PI * 2);
      ctx.fill();
    });

    // Builder claim badge (entity.owner)
    if (p.owner) {
      const cx = px + pw / 2;
      const cy = py + ph / 2;
      ctx.save();
      ctx.fillStyle = ownerColor(p.owner);
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ownerInitials(p.owner), cx, cy + 0.5);
      ctx.restore();
    }
    ctx.restore();
  });

  // Exterior overall footprint dimension lines (top width & left depth).
  const fp = footprintDimensions(placed, doc.activeLevel);
  if (fp && fp.width_mm > 0 && fp.depth_mm > 0) {
    const x0 = view.offsetX + mmToPx(fp.minX);
    const x1 = view.offsetX + mmToPx(fp.maxX);
    const y0 = view.offsetY + mmToPx(fp.minY);
    const y1 = view.offsetY + mmToPx(fp.maxY);
    const off = 22;
    ctx.save();
    ctx.strokeStyle = 'rgba(159, 216, 255, 0.55)';
    ctx.fillStyle = '#9fd8ff';
    ctx.lineWidth = 1;
    ctx.font = 'bold 11px "Space Mono", monospace';
    // Top horizontal dimension
    ctx.beginPath();
    ctx.moveTo(x0, y0 - off); ctx.lineTo(x1, y0 - off);
    ctx.moveTo(x0, y0 - off - 5); ctx.lineTo(x0, y0 - off + 5);
    ctx.moveTo(x1, y0 - off - 5); ctx.lineTo(x1, y0 - off + 5);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(fmtFtIn(fp.width_ft), (x0 + x1) / 2, y0 - off - 4);
    // Left vertical dimension
    ctx.beginPath();
    ctx.moveTo(x0 - off, y0); ctx.lineTo(x0 - off, y1);
    ctx.moveTo(x0 - off - 5, y0); ctx.lineTo(x0 - off + 5, y0);
    ctx.moveTo(x0 - off - 5, y1); ctx.lineTo(x0 - off + 5, y1);
    ctx.stroke();
    ctx.translate(x0 - off - 6, (y0 + y1) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(fmtFtIn(fp.depth_ft), 0, 0);
    ctx.restore();
  }

  // Room dimension + custom name labels when enclosed (cached per model change).
  if (activeRegion.isEnclosed) {
    const rooms = roomsForLevel(placed, doc.activeLevel);
    const roomNames = (doc.project && doc.project.roomNames) || {};
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const rm of rooms) {
      const rx = view.offsetX + mmToPx(rm.cx_mm);
      const ry = view.offsetY + mmToPx(rm.cy_mm);
      const customName = roomNames[roomNameKey(doc.activeLevel, rm)];
      if (customName || rm.use) {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px "Space Mono", monospace';
        ctx.fillText(customName || rm.use, rx, ry - 18);
      }
      ctx.fillStyle = 'rgba(220, 238, 255, 0.78)';
      ctx.font = 'bold 11px "Space Mono", monospace';
      ctx.fillText(`${fmtFtIn(rm.width_ft)} × ${fmtFtIn(rm.depth_ft)}`, rx, ry - 4);
      ctx.fillStyle = 'rgba(159, 216, 255, 0.65)';
      ctx.font = '10px "Space Mono", monospace';
      if (rooms.length > 1 && !rm.reachable) ctx.fillStyle = '#ffd54f';
      ctx.fillText(`${Math.round(rm.sqFt)} sq ft${rooms.length > 1 && !rm.reachable ? ' · No entry route' : ''}`, rx, ry + 10);
    }
    ctx.restore();
  } else if (activeEnts.some(e => e.kind === 'wall')) {
    // Highlight unconnected exterior wall ends in amber so users see where the shell is open.
    const gaps = openEndpointsForLevel(placed, doc.activeLevel);
    ctx.save();
    for (const g of gaps) {
      const gx = view.offsetX + mmToPx(g.x);
      const gy = view.offsetY + mmToPx(g.y);
      ctx.strokeStyle = '#ffb300';
      ctx.fillStyle = 'rgba(255, 179, 0, 0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(gx, gy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  for (const preview of ui.repairPreview || []) {
    if (doc.activeLevel !== 'L1') break;
    const r = entityPlanRect(preview);
    const x = view.offsetX + mmToPx(r.x0), y = view.offsetY + mmToPx(r.y0);
    const w = mmToPx(r.w_mm), h = mmToPx(r.h_mm);
    ctx.save();
    ctx.fillStyle = 'rgba(52,211,153,.6)';
    ctx.fillRect(x,y,w,h);
    ctx.strokeStyle = '#bcffda';
    ctx.lineWidth = 3;
    ctx.setLineDash([6,3]);
    ctx.strokeRect(x-4,y-4,w+8,h+8);
    ctx.restore();
  }

  // Draw in-place swap highlight when hovering a compatible existing wall.
  if (ui.dragState && ui.swapTarget != null && placed[ui.swapTarget]) {
    const t = placed[ui.swapTarget];
    const r = entityPlanRect(t);
    const sx = view.offsetX + mmToPx(r.x0);
    const sy = view.offsetY + mmToPx(r.y0);
    const pw = mmToPx(r.w_mm);
    const ph = mmToPx(r.h_mm);
    ctx.save();
    ctx.fillStyle = 'rgba(67, 160, 71, 0.35)';
    ctx.strokeStyle = '#66bb6a';
    ctx.lineWidth = 2.5;
    ctx.fillRect(sx, sy, pw, ph);
    ctx.strokeRect(sx, sy, pw, ph);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px "Space Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SWAP', sx + pw / 2, sy + ph / 2);
    ctx.restore();
  }

  // Draw Shift-drag contiguous wall run preview
  if (ui.dragState && ui.runPreview && ui.runPreview.length > 0) {
    const bb = getModuleBBox(ui.dragState.mod, ui.dragState.dir);
    const pw = mmToPx(bb.w);
    const ph = mmToPx(bb.h);
    ctx.save();
    ctx.fillStyle = 'rgba(79, 195, 247, 0.22)';
    ctx.strokeStyle = '#4fc3f7';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 3]);
    for (const pos of ui.runPreview) {
      const rx = view.offsetX + mmToPx(pos.x_mm);
      const ry = view.offsetY + mmToPx(pos.y_mm);
      ctx.fillRect(rx, ry, pw, ph);
      ctx.strokeRect(rx, ry, pw, ph);
    }
    ctx.restore();
  }

  // Draw snap indicator
  if (ui.snapTarget && ui.dragState && !ui.runPreview) {
    const sx = view.offsetX + mmToPx(ui.snapTarget.x_mm);
    const sy = view.offsetY + mmToPx(ui.snapTarget.y_mm);
    ctx.strokeStyle = '#4fc3f7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const joint = ui.snapTarget.joint;
    const contact = ui.snapTarget.connection;
    const jointX = joint?.x ?? contact?.contact_x_mm ?? ui.snapTarget.x_mm;
    const jointY = joint?.y ?? contact?.contact_y_mm ?? ui.snapTarget.y_mm;
    ctx.arc(view.offsetX + mmToPx(jointX),view.offsetY + mmToPx(jointY),8,0,Math.PI*2);
    ctx.stroke();

    const bb = getModuleBBox(ui.dragState.mod, ui.dragState.dir);
    const pw = mmToPx(bb.w);
    const ph = mmToPx(bb.h);
    ctx.fillStyle = 'rgba(79, 195, 247, 0.15)';
    ctx.strokeStyle = 'rgba(79, 195, 247, 0.5)';
    ctx.lineWidth = 1;
    ctx.fillRect(sx, sy, pw, ph);
    ctx.strokeRect(sx, sy, pw, ph);
  }

  // Draw drag preview at cursor
  if (ui.dragState && !ui.snapTarget && ui.swapTarget == null) {
    const bb = getModuleBBox(ui.dragState.mod, ui.dragState.dir);
    const pw = mmToPx(bb.w);
    const ph = mmToPx(bb.h);
    ctx.fillStyle = 'rgba(79, 195, 247, 0.1)';
    ctx.strokeStyle = 'rgba(79, 195, 247, 0.3)';
    ctx.lineWidth = 1;
    ctx.fillRect(ui.mouseCanvasX - pw/2, ui.mouseCanvasY - ph/2, pw, ph);
    ctx.strokeRect(ui.mouseCanvasX - pw/2, ui.mouseCanvasY - ph/2, pw, ph);
  }

  // Red-flag rejection feedback (e.g. an off-region L2 drop — §5). Transient;
  // ui.rejectFlash is cleared on a timer by the caller that set it.
  if (ui.rejectFlash) {
    const { x, y } = ui.rejectFlash;
    ctx.save();
    ctx.strokeStyle = '#e53935';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 9, y - 9); ctx.lineTo(x + 9, y + 9);
    ctx.moveTo(x + 9, y - 9); ctx.lineTo(x - 9, y + 9);
    ctx.stroke();
    ctx.restore();
  }

  // Tape Measure overlay (Measure tool)
  if (ui.measurePts) {
    const { x1, y1, x2, y2 } = ui.measurePts;
    const px1 = view.offsetX + mmToPx(x1), py1 = view.offsetY + mmToPx(y1);
    const px2 = view.offsetX + mmToPx(x2), py2 = view.offsetY + mmToPx(y2);
    const distMm = Math.hypot(x2 - x1, y2 - y1);
    const distFt = distMm / (12 * IN_TO_MM);
    ctx.save();
    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(px1, py1); ctx.lineTo(px2, py2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffd54f';
    for (const [cx, cy] of [[px1, py1], [px2, py2]]) {
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
    }
    const mx = (px1 + px2) / 2, my = (py1 + py2) / 2;
    const lbl = `${fmtFtIn(distFt)} (${Math.round(distMm)} mm)`;
    ctx.font = 'bold 11px "Space Mono", monospace';
    const tw = ctx.measureText(lbl).width + 12;
    ctx.fillStyle = 'rgba(12, 20, 36, 0.9)';
    ctx.fillRect(mx - tw / 2, my - 22, tw, 18);
    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 1;
    ctx.strokeRect(mx - tw / 2, my - 22, tw, 18);
    ctx.fillStyle = '#ffd54f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, mx, my - 13);
    ctx.restore();
  }

  // Compass badge (bottom-right of canvas)
  {
    const northDeg = doc.project?.northDeg || 0;
    const cx = canvas.width - 34, cy = canvas.height - 34;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(15, 24, 48, 0.8)';
    ctx.strokeStyle = '#3a5a8a';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.rotate((northDeg * Math.PI) / 180);
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(4, 2); ctx.lineTo(-4, 2); ctx.closePath(); ctx.fill();
    ctx.font = 'bold 9px "Space Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, 9);
    ctx.restore();
  }

  // Status
  const status = document.getElementById('status');
  if (ui.measureMode) {
    status.textContent = ui.measurePts && !ui.measurePts.pinned
      ? 'Measure: click second point to pin distance · Esc to exit'
      : 'Measure: click start point anywhere on the plan · Esc to exit';
  } else if (ui.moveMode) {
    status.textContent = 'Move mode: drag any fixture to reposition · Esc to exit';
  } else if (ui.claimMode) {
    status.textContent = ui.claimOwner
      ? `Claim mode (${ownerInitials(ui.claimOwner)}): click walls to assign/clear · Esc to exit`
      : 'Claim mode (unclaim): click walls to clear owner · Esc to exit';
  } else if (ui.dragState && ui.swapTarget != null) {
    status.textContent = `Click to swap wall with ${ui.dragState.mod.label}`;
  } else if (ui.dragState) {
    status.textContent = ui.snapTarget
      ? `Snap: ${ui.snapTarget.connection ? "T-junction · " + ui.snapTarget.connection.blocking : ui.snapTarget.joint?.label || ui.dragState.dir} · (${ui.snapTarget.x_mm.toFixed(0)}, ${ui.snapTarget.y_mm.toFixed(0)}) mm · R rotate · Esc cancel`
      : `Placing ${ui.dragState.mod.label} (${ui.dragState.dir}) · R rotate · Space+drag pan`;
  } else {
    const modCount = placed.filter(e => e.kind !== 'foundation').length;
    const fpLabel = fp ? ` · ${fmtFtIn(fp.width_ft)} × ${fmtFtIn(fp.depth_ft)}` : '';
    const openMsg = (!activeRegion.isEnclosed && activeEnts.some(e => e.kind === 'wall'))
      ? ' · open ends highlighted in amber'
      : '';
    status.textContent = `${modCount} modules placed${fpLabel}${openMsg} · Space+drag to pan`;
  }

  // Show/hide rotate button
  document.getElementById('btn-rotate').style.display = ui.dragState ? '' : 'none';

  // Blocking mode label follows cursor when dragging interior wall
  if (ui.dragState && ui.dragState.mod.interior) {
    const labelX = ui.mouseCanvasX + 16;
    const labelY = ui.mouseCanvasY - 20;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = ui.blockingMode === 'C' ? '#4fc3f7' : '#555';
    ctx.fillText('C - Continuous', labelX, labelY);
    ctx.fillStyle = ui.blockingMode === 'T' ? '#4fc3f7' : '#555';
    ctx.fillText('T - Transverse', labelX, labelY + 14);
  }
}
