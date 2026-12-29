// =====================================================
// PANEL INFO — contextual "How This Panel Is Built" drawer/modal.
// Bridges Iconic CAD library cards & 3D inspection directly to OSE Wiki specs,
// the 301 ICHL Registry, and the Iconic Tutor walkthrough.
// =====================================================
import { IN_TO_MM } from './constants.js';
import { enumerateMembers } from './members.js';
import { designIdFor, inFrac, esc } from './designs.js';
import { isManifestSystem } from './systems.js';

const WIKI_BASE = 'https://wiki.opensourceecology.org/wiki';
const TUTOR_BASE = 'https://opensourceecology.github.io/iconic-tutor';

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
    links: [
      { label: 'OSE Seed Eco-Home 4 Wiki ↗', url: wikiTopic },
      { label: '301 ICHL Icon Registry ↗', url: `${WIKI_BASE}/Registry_for_the_301_ICHL_Icons` },
      { label: 'Learn Framing in Iconic Tutor ↗', url: `${TUTOR_BASE}/coach.html` },
    ],
  };
}

export function openPanelInfo(mod) {
  const modal = document.getElementById('panel-info-modal');
  const body = document.getElementById('panel-info-body');
  if (!modal || !body || !mod) return;
  const info = panelSummaryData(mod);
  const cutListHtml = info.cuts.length
    ? `<ul style="margin:6px 0 10px 18px;font-size:11px;line-height:1.55;color:#cfe8ff;">${info.cuts.map(c => `<li><strong>${c.qty}×</strong> ${esc(c.desc)}</li>`).join('')}</ul>`
    : `<p style="font-size:11px;color:#8a93a8;margin:6px 0 10px;">External manifest module — geometry baked from library BREPs.</p>`;
  const linksHtml = info.links.map(l =>
    `<a href="${esc(l.url)}" target="_blank" rel="noopener" style="display:inline-block;margin:4px 8px 4px 0;padding:5px 9px;background:#0f1830;border:1px solid #3a5a8a;border-radius:4px;color:#9fd8ff;font-size:11px;text-decoration:none;">${esc(l.label)}</a>`
  ).join('');

  body.innerHTML =
    `<h2 style="margin-bottom:4px;color:#4fc3f7;">// ${esc(info.designId)} · ${esc(info.label)} //</h2>` +
    `<p style="font-size:11px;color:#9ab;margin-bottom:10px;">${esc(info.dims)}${info.oc ? ` · ${esc(info.oc)}` : ''}${mod.interior ? ' · Interior partition' : ' · Exterior load-bearing'}</p>` +
    `<div style="font-size:11px;color:#8fb8dd;letter-spacing:0.8px;text-transform:uppercase;margin-bottom:2px;">Framing Breakdown</div>` +
    cutListHtml +
    `<div style="border-top:1px solid #2a3a5c;padding-top:10px;margin-top:8px;">${linksHtml}</div>`;
  modal.classList.add('open');
}

export function closePanelInfo() {
  document.getElementById('panel-info-modal')?.classList.remove('open');
}
