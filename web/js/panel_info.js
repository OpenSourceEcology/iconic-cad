// =====================================================
// PANEL INFO — contextual "How This Panel Is Built" drawer/modal
// with interactive 0% -> 100% Step-by-Step 3D Assembly Scrubber.
// Bridges Iconic CAD library cards & 3D inspection directly to OSE Wiki specs,
// the 301 ICHL Registry, and the Iconic Tutor walkthrough.
// =====================================================
import { IN_TO_MM, STUD_DEPTH, OSB_THICK } from './constants.js';
import { enumerateMembers, memberDepths } from './members.js';
import { designIdFor, inFrac, esc } from './designs.js';
import { isManifestSystem } from './systems.js';
import { buildAssemblySteps, ASSEMBLY_STAGE_DEFS } from './assembly_steps.js';
export { buildAssemblySteps, ASSEMBLY_STAGE_DEFS };

let _THREE = null;
async function loadThree() {
  if (!_THREE) _THREE = await import('three');
  return _THREE;
}

const WIKI_BASE = 'https://wiki.opensourceecology.org/wiki';
function coachUrl(mod) {
  const here=globalThis.location;
  const local=['localhost','127.0.0.1'].includes(here?.hostname);
  const base=local ? 'http://127.0.0.1:4173/' : 'https://opensourceecology.github.io/iconic-tutor/';
  const url=new URL('coach.html',base);
  url.searchParams.set('panel',mod.id);
  url.hash='coach-scrubber';
  return url.href;
}

export function panelSummaryData(mod) {
  const wIn = Math.round((mod.width_mm || 0) / IN_TO_MM);
  const hIn = Math.round((mod.height_mm || 96 * IN_TO_MM) / IN_TO_MM);
  const dIn = Math.round(((mod.depth_mm || 150.8125) / IN_TO_MM) * 16) / 16;
  const isManifest = isManifestSystem(mod.system);
  const designId = isManifest ? mod.id : designIdFor(mod);

  const cutMap = new Map();
  const upright = new Set(['stud', 'king', 'jack', 'top_cripple', 'lower_cripple', 'short_stud', 'upper_stud', 'flat_stud']);
  if (!isManifest && !mod.fixture) {
    let hasSheathing = false;
    for (const m of enumerateMembers(mod)) {
      if (m.role === 'sheathing') { hasSheathing = true; continue; }
      const len = inFrac((upright.has(m.role) ? m.h_mm : (m.length_mm || m.w_mm)) / IN_TO_MM);
      const k = `${m.nominal} ${m.role.replace(/_/g, ' ')} @ ${len}″`;
      cutMap.set(k, (cutMap.get(k) || 0) + (m.plies || 1));
    }
    if (hasSheathing) {
      const sheets = Math.max(1, Math.ceil(wIn / 48));
      cutMap.set(`OSB 7/16″ sheathing (${wIn}″×${hIn}″, cut opening on install)`, sheets);
    }
  }

  const wikiTopic = mod.aperture?.type === 'window'
    ? `${WIKI_BASE}/Seed_Eco-Home_4_3D_CAD`
    : mod.aperture
      ? `${WIKI_BASE}/Seed_Eco-Home_4_Module_Breakdown`
      : `${WIKI_BASE}/Seed_Eco-Home_4_Build_Instructions`;

  return {
    designId,
    label: mod.label || mod.id,
    dims: `${wIn}″ W × ${hIn}″ H × ${dIn}″ D`,
    oc: mod.stud_spacing_mm ? `${Math.round(mod.stud_spacing_mm / IN_TO_MM)}″ OC` : null,
    cuts: [...cutMap.entries()].map(([desc, qty]) => ({ desc, qty })),
    steps: buildAssemblySteps(mod),
    links: [
      { label: 'OSE Seed Eco-Home 4 Wiki ↗', url: wikiTopic },
      { label: '301 ICHL Icon Registry ↗', url: `${WIKI_BASE}/Registry_for_the_301_ICHL_Icons` },
      { label: 'Learn Framing in Iconic Tutor ↗', url: coachUrl(mod) },
    ],
  };
}

// ---- Scrubber 3D Renderer state (single shared instance inside modal) ----
let _scrubRenderer = null;
let _scrubScene = null;
let _scrubCamera = null;
let _scrubRoot = null;
let _scrubRaf = null;
let _scrubPlayTimer = null;
let _scrubAzimuth = 0.52;
let _scrubTarget = null;
let _scrubRadius = 3500;

let _scrubMats = null;
function getScrubMats(THREE) {
  if (_scrubMats) return _scrubMats;
  _scrubMats = {
    timber:    new THREE.MeshStandardMaterial({ color: 0xe3b972, roughness: 0.76, metalness: 0.04 }),
    highlight: new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0x5c3c00, roughness: 0.55, metalness: 0.12 }),
    osb:       new THREE.MeshStandardMaterial({ color: 0xcab68c, transparent: true, opacity: 0.72, roughness: 0.88 }),
    osbHi:     new THREE.MeshStandardMaterial({ color: 0xf4cf6b, transparent: true, opacity: 0.82, roughness: 0.7 }),
    glass:     new THREE.MeshStandardMaterial({ color: 0x7ec8e3, transparent: true, opacity: 0.42, roughness: 0.12, side: THREE.DoubleSide }),
    nail:      new THREE.MeshStandardMaterial({ color: 0x4fc3f7, emissive: 0x165a8a, roughness: 0.3, metalness: 0.7 }),
    edge:      new THREE.LineBasicMaterial({ color: 0x3b2c1a, transparent: true, opacity: 0.45 }),
  };
  return _scrubMats;
}

function stopScrubLoop() {
  if (_scrubRaf !== null) { cancelAnimationFrame(_scrubRaf); _scrubRaf = null; }
  if (_scrubPlayTimer !== null) { clearInterval(_scrubPlayTimer); _scrubPlayTimer = null; }
}

function disposeScrubRoot() {
  if (!_scrubRoot) return;
  _scrubRoot.traverse(obj => { if ((obj.isMesh || obj.isLineSegments) && obj.geometry) obj.geometry.dispose(); });
  _scrubRoot.clear();
}

function renderScrubStage(THREE, mod, steps, stepIdx) {
  if (!_scrubRoot || !mod || !steps.length) return;
  disposeScrubRoot();
  const mats = getScrubMats(THREE);
  const isInt = !!mod.interior;
  const D = isInt ? (3.5 * IN_TO_MM) : STUD_DEPTH;
  const O = isInt ? 0 : OSB_THICK;
  const addBox = (w, d, h, x, y, z, mat) => {
    const geom = new THREE.BoxGeometry(w, d, h);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(x, y, z);
    _scrubRoot.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom), mats.edge);
    edges.position.set(x, y, z);
    _scrubRoot.add(edges);
  };

  for (let i = 0; i <= stepIdx && i < steps.length; i++) {
    const st = steps[i];
    const isActive = (i === stepIdx);
    if (st.isFastenerStage) {
      const H = mod.height_mm || 96 * IN_TO_MM;
      const W = mod.width_mm;
      const count = Math.max(4, Math.round(W / 305));
      for (let k = 0; k <= count; k++) {
        const nx = (W * k) / count;
        for (const nz of [20, H - 20, H * 0.5]) {
          const dot = new THREE.Mesh(new THREE.SphereGeometry(14, 8, 8), mats.nail);
          dot.position.set(nx, -O - 12, nz);
          _scrubRoot.add(dot);
        }
      }
      if (mod.aperture && (mod.aperture.type === 'window' || mod.aperture.type === 'sliding')) {
        const a = mod.aperture;
        const roW = a.ro_w_in * IN_TO_MM;
        const roH = a.ro_h_in * IN_TO_MM;
        const sillZ = (a.sill_in || 0) * IN_TO_MM;
        addBox(roW - 20, 14, roH - 20, W / 2, D / 2, sillZ + roH / 2, mats.glass);
      }
      continue;
    }
    for (const m of st.members) {
      const cx = m.x_mm + m.w_mm / 2;
      const cz = m.z_mm + m.h_mm / 2;
      if (m.role === 'sheathing') {
        if (O <= 0) continue;
        addBox(m.w_mm, O, m.h_mm, cx, -O / 2, cz, isActive ? mats.osbHi : mats.osb);
      } else {
        for (const [y, d] of memberDepths(m, D)) {
          addBox(m.w_mm, d, m.h_mm, cx, y + d / 2, cz, isActive ? mats.highlight : mats.timber);
        }
      }
    }
  }

  const W = mod.width_mm || 1219;
  const H = mod.height_mm || 2438;
  _scrubTarget.set(W / 2, D / 2, H / 2);
  _scrubRadius = Math.max(W, H) * 1.65;
}

async function mountScrubber3D(container, mod, steps) {
  if (!container || !steps.length || typeof document === 'undefined') return;
  try {
    const THREE = await loadThree();
    if (!_scrubTarget) _scrubTarget = new THREE.Vector3();
    if (!_scrubRenderer) {
      _scrubRenderer = new THREE.WebGLRenderer({ antialias: true });
      _scrubRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      _scrubRenderer.setClearColor(0x0c1528);
      _scrubScene = new THREE.Scene();
      _scrubCamera = new THREE.PerspectiveCamera(40, 1.6, 1, 60000);
      _scrubScene.add(new THREE.HemisphereLight(0xf2f7ff, 0x3b4252, 0.95));
      const dl = new THREE.DirectionalLight(0xfff6e8, 1.0);
      dl.position.set(2200, -3200, 4200);
      _scrubScene.add(dl);
      _scrubRoot = new THREE.Group();
      _scrubScene.add(_scrubRoot);
    }
    const w = 360, h = 210;
    _scrubRenderer.setSize(w, h);
    _scrubCamera.aspect = w / h;
    _scrubCamera.updateProjectionMatrix();
    container.innerHTML = '';
    _scrubRenderer.domElement.style.cssText = 'width:100%;height:210px;border-radius:6px;display:block;border:1px solid #2a3a5c;';
    container.appendChild(_scrubRenderer.domElement);

    const slider = document.getElementById('panel-scrub-slider');
    const stageLabel = document.getElementById('panel-scrub-stage');
    const pctLabel = document.getElementById('panel-scrub-pct');
    const whyEl = document.getElementById('panel-scrub-why');
    const playBtn = document.getElementById('panel-scrub-play');

    const applyIdx = (idx) => {
      const clamped = Math.max(0, Math.min(steps.length - 1, idx));
      const st = steps[clamped];
      const pct = Math.round(((clamped + 1) / steps.length) * 100);
      if (slider) slider.value = String(clamped);
      if (stageLabel) stageLabel.textContent = `Step ${clamped + 1}/${steps.length}: ${st.title}`;
      if (pctLabel) pctLabel.textContent = `${pct}%`;
      if (whyEl) whyEl.textContent = st.why;
      renderScrubStage(THREE, mod, steps, clamped);
    };

    slider?.addEventListener('input', () => applyIdx(Number(slider.value)));
    document.getElementById('panel-scrub-prev')?.addEventListener('click', () => applyIdx(Number(slider?.value || 0) - 1));
    document.getElementById('panel-scrub-next')?.addEventListener('click', () => applyIdx(Number(slider?.value || 0) + 1));
    playBtn?.addEventListener('click', () => {
      if (_scrubPlayTimer !== null) {
        clearInterval(_scrubPlayTimer);
        _scrubPlayTimer = null;
        playBtn.textContent = '▶ Play Build';
        return;
      }
      let cur = 0;
      applyIdx(0);
      playBtn.textContent = '⏸ Pause';
      _scrubPlayTimer = setInterval(() => {
        cur++;
        if (cur >= steps.length) {
          clearInterval(_scrubPlayTimer);
          _scrubPlayTimer = null;
          playBtn.textContent = '▶ Play Build';
          return;
        }
        applyIdx(cur);
      }, 1150);
    });

    // Start at full 100% assembled view, ready to scrub 0% -> 100%
    applyIdx(steps.length - 1);
    stopScrubLoop();
    const tick = () => {
      _scrubRaf = requestAnimationFrame(tick);
      _scrubAzimuth += 0.005;
      const polar = Math.PI * 0.36;
      _scrubCamera.position.set(
        _scrubTarget.x + _scrubRadius * Math.sin(polar) * Math.sin(_scrubAzimuth),
        _scrubTarget.y - _scrubRadius * Math.sin(polar) * Math.cos(_scrubAzimuth),
        _scrubTarget.z + _scrubRadius * Math.cos(polar),
      );
      _scrubCamera.up.set(0, 0, 1);
      _scrubCamera.lookAt(_scrubTarget);
      _scrubRenderer.render(_scrubScene, _scrubCamera);
    };
    _scrubRaf = requestAnimationFrame(tick);
  } catch (_) {
    container.innerHTML = '<div style="padding:12px;color:#8a93a8;font-size:11px;">3D scrubber unavailable in this browser context.</div>';
  }
}

export function openPanelInfo(mod) {
  const modal = document.getElementById('panel-info-modal');
  const body = document.getElementById('panel-info-body');
  if (!modal || !body || !mod) return;
  const info = panelSummaryData(mod);
  const steps = info.steps;

  const scrubberHtml = steps.length
    ? `<div style="margin:8px 0 12px;padding:10px;background:#0b1324;border:1px solid #263a5e;border-radius:6px;">` +
        `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">` +
          `<strong id="panel-scrub-stage" style="font-size:11px;color:#ffd54f;">Step ${steps.length}/${steps.length}</strong>` +
          `<span id="panel-scrub-pct" style="font-size:11px;color:#4fc3f7;font-weight:bold;">100%</span>` +
        `</div>` +
        `<div id="panel-scrub-canvas" style="margin-bottom:8px;"></div>` +
        `<input type="range" id="panel-scrub-slider" min="0" max="${steps.length - 1}" step="1" value="${steps.length - 1}" style="width:100%;accent-color:#ffd54f;cursor:pointer;">` +
        `<div style="display:flex;gap:6px;margin:6px 0;">` +
          `<button type="button" id="panel-scrub-prev" style="padding:3px 8px;background:#16213e;border:1px solid #3a5a8a;border-radius:4px;color:#cfe8ff;cursor:pointer;font-size:10px;">◀ Prev</button>` +
          `<button type="button" id="panel-scrub-play" style="flex:1;padding:3px 8px;background:#1b3b28;border:1px solid #43a047;border-radius:4px;color:#c8f7d0;cursor:pointer;font-size:10px;font-weight:bold;">▶ Play Build</button>` +
          `<button type="button" id="panel-scrub-next" style="padding:3px 8px;background:#16213e;border:1px solid #3a5a8a;border-radius:4px;color:#cfe8ff;cursor:pointer;font-size:10px;">Next ▶</button>` +
        `</div>` +
        `<div id="panel-scrub-why" style="font-size:11px;line-height:1.45;color:#cfe8ff;background:#101d36;padding:6px 8px;border-left:3px solid #ffd54f;border-radius:3px;"></div>` +
      `</div>`
    : '';

  const cutListHtml = info.cuts.length
    ? `<ul style="margin:6px 0 10px 18px;font-size:11px;line-height:1.55;color:#cfe8ff;">${info.cuts.map(c => `<li><strong>${c.qty}×</strong> ${esc(c.desc)}</li>`).join('')}</ul>`
    : `<p style="font-size:11px;color:#8a93a8;margin:6px 0 10px;">External manifest module — geometry baked from library BREPs.</p>`;
  const linksHtml = info.links.map(l =>
    `<a href="${esc(l.url)}" target="_blank" rel="noopener" style="display:inline-block;margin:4px 8px 4px 0;padding:5px 9px;background:#0f1830;border:1px solid #3a5a8a;border-radius:4px;color:#9fd8ff;font-size:11px;text-decoration:none;">${esc(l.label)}</a>`
  ).join('');

  body.innerHTML =
    `<h2 style="margin-bottom:4px;color:#4fc3f7;">// ${esc(info.designId)} · ${esc(info.label)} //</h2>` +
    `<p style="font-size:11px;color:#9ab;margin-bottom:6px;">${esc(info.dims)}${info.oc ? ` · ${esc(info.oc)}` : ''}${mod.interior ? ' · Interior partition' : ' · Exterior load-bearing'}</p>` +
    scrubberHtml +
    `<div style="font-size:11px;color:#8fb8dd;letter-spacing:0.8px;text-transform:uppercase;margin-bottom:2px;">Framing Breakdown</div>` +
    cutListHtml +
    `<div style="border-top:1px solid #2a3a5c;padding-top:10px;margin-top:8px;">${linksHtml}</div>`;
  if (steps.length) {
    const guide = document.createElement('details');
    guide.className = 'panel-guide';
    const summary = document.createElement('summary');
    summary.textContent = 'Ask about this panel';
    const answer = document.createElement('p');
    answer.setAttribute('aria-live','polite');
    guide.append(summary);
    const a = mod.aperture;
    const questions = [
      ['What changes at an opening?', a ?
        `This ${a.type.replaceAll('_',' ')} has a ${a.ro_w_in}″ × ${a.ro_h_in}″ rough opening. Compare the jack studs at its sides with the full-height studs. The header spans the gap.` :
        'This panel has no opening. Compare its continuous studs with the shorter pieces around a window.'],
      ['What should I count?', info.cuts.map(c => c.qty + ' × ' + c.desc).join(' · ')],
      ...steps.map(step => [step.title,step.why]),
    ];
    for (const [label, text] of questions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'repair-action';
      button.textContent = label;
      button.onclick = () => {
        answer.textContent = text;
        const i = steps.findIndex(s => s.title === label);
        if (i < 0) return;
        const slider = document.getElementById('panel-scrub-slider');
        slider.value = i;
        slider.dispatchEvent(new Event('input'));
      };
      guide.append(button);
    }
    guide.append(answer);
    body.querySelector('h2').after(guide);
  }
  modal.classList.add('open');

  if (steps.length) {
    mountScrubber3D(document.getElementById('panel-scrub-canvas'), mod, steps);
  }
}

export function closePanelInfo() {
  stopScrubLoop();
  document.getElementById('panel-info-modal')?.classList.remove('open');
}
