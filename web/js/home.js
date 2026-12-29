// =====================================================
// HOME — landing screen logic.
// Manages the #home-view / #design-view toggle and the
// cross-fading hero background.
// =====================================================
import { openProjectOptions, resetProjectOptions } from './options.js';
import { resetDoc } from './state.js';
import { markModelChanged } from './app.js';
import { readDraft } from './autosave.js';
import { applyLoadedData } from './load.js';
import { readShareFromHash } from './share.js';
import { findFlawChallenge, setActiveChallenge } from './challenges.js';

// ---------------------------------------------------------------------------
// HERO MEDIA CONFIG — optional full-bleed media layer behind the home view.
// Each entry: { type: 'video'|'image', src: 'path/to/file' }
// Empty by default; the CSS grid background is used instead.
// To add footage: push entries here. No other changes needed.
// TODO: add real footage/imagery here when available.
// ---------------------------------------------------------------------------
const HERO_MEDIA = [
  // { type: 'video', src: 'assets/hero-build.mp4' },
  // { type: 'image', src: 'assets/hero-still.jpg' },
];

// Milliseconds between cross-fades. Keep in sync with comment in home.css.
const FADE_INTERVAL_MS = 6000;

const _reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let _frames = [];
let _currentFrame = 0;
let _fadeTimer = null;

// ---------------------------------------------------------------------------
// Hero frame construction
// ---------------------------------------------------------------------------
function buildHeroFrames() {
  const container = document.getElementById('hero-media-layer');
  _frames = [];

  HERO_MEDIA.forEach((item, i) => {
    let el;

    if (item.type === 'video' && item.src) {
      el = document.createElement('video');
      el.src = item.src;
      el.muted = true;
      el.loop = true;
      el.playsInline = true;
      if (!_reduced) el.autoplay = true;
    } else {
      el = document.createElement('div');
      if (item.src) {
        el.style.backgroundImage = `url('${item.src}')`;
      } else if (item._placeholderBg) {
        el.style.backgroundImage = item._placeholderBg;
      }
    }

    el.className = 'hero-frame';
    el.style.opacity = i === 0 ? '1' : '0';
    container.appendChild(el);
    _frames.push(el);
  });
}

function startFade() {
  if (_reduced || _frames.length < 2 || _fadeTimer) return;
  _fadeTimer = setInterval(() => {
    const prev = _currentFrame;
    _currentFrame = (_currentFrame + 1) % _frames.length;
    _frames[prev].style.opacity = '0';
    _frames[_currentFrame].style.opacity = '1';
  }, FADE_INTERVAL_MS);
}

function stopFade() {
  clearInterval(_fadeTimer);
  _fadeTimer = null;
}

function pauseVideos() {
  _frames.forEach(f => { if (f.tagName === 'VIDEO') f.pause(); });
}

function resumeVideos() {
  if (_reduced) return;
  _frames.forEach((f, i) => {
    if (f.tagName === 'VIDEO' && i === _currentFrame) {
      f.play().catch(() => {});
    }
  });
}

// ---------------------------------------------------------------------------
// View switching — called from buttons and from main.js boot
// ---------------------------------------------------------------------------
function refreshResumeButton() {
  const btn = document.getElementById('btn-home-resume');
  if (!btn) return;
  const draft = readDraft();
  if (!draft) {
    btn.style.display = 'none';
    return;
  }
  btn.style.display = '';
  const sub = btn.querySelector('.home-btn-sub');
  if (sub) sub.textContent = `${draft.name} · ${draft.count} modules`;
}

export function showHome() {
  refreshResumeButton();
  document.getElementById('home-view').style.display = '';
  if (!_reduced) {
    resumeVideos();
    startFade();
  }
}

export function showDesign() {
  document.getElementById('home-view').style.display = 'none';
  pauseVideos();
  stopFade();
  // Let render2d recalculate canvas dimensions now that design view is visible.
  window.dispatchEvent(new Event('resize'));
}

// ---------------------------------------------------------------------------
// LOAD button — just opens the existing #load-input picker. The actual view
// switch is driven by the 'iconic:loaded' event (wired in initHome), which
// io.js fires ONLY after a file parses + applies. Cancel/bad-file → no event →
// stay on home. This replaces an earlier focus/change-timing race that could
// drop the first load (the change listener got torn down before it fired).
// ---------------------------------------------------------------------------
function onLoadClick() {
  document.getElementById('load-input').click();
}

// ---------------------------------------------------------------------------
// Init — call once from main.js after initUI()
// ---------------------------------------------------------------------------
export function initHome() {
  buildHeroFrames();

  // DESIGN ECO HOME → enter design view AND open the write-once setup modal on
  // the fresh design. LOAD ECO HOME (onLoadClick) does NOT open it — a loaded
  // file already carries its project data (io.js supplies defaults for old files).
  document.getElementById('btn-home-design').addEventListener('click', () => {
    // Fresh design: wipe any previously-loaded layout/levels/project intent so
    // they don't bleed in, drop the options write-once latch, then re-render the
    // now-empty plan and re-prompt setup.
    setActiveChallenge(null);
    resetDoc();
    resetProjectOptions();
    // Skip autosave on empty reset so clicking DESIGN ECO HOME does not wipe a
    // previous draft before the user actually confirms GO and places walls.
    markModelChanged({ skipAutosave: true });
    window.dispatchEvent(new Event('iconic:project')); // refresh floor switcher
    showDesign();
    openProjectOptions();
  });
  document.getElementById('btn-home-load').addEventListener('click', () => { setActiveChallenge(null); onLoadClick(); });
  document.getElementById('btn-home-resume')?.addEventListener('click', () => {
    const draft = readDraft();
    if (!draft) return;
    try {
      setActiveChallenge(null);
      applyLoadedData(draft.data);
      markModelChanged();
      window.dispatchEvent(new Event('iconic:project'));
      window.dispatchEvent(new Event('iconic:loaded'));
    } catch (err) {
      alert(`Could not restore autosaved design: ${err.message}`);
    }
  });

  const launchChallenge = (id) => {
    const ch = findFlawChallenge(id);
    if (!ch) return false;
    try {
      setActiveChallenge(ch.id);
      applyLoadedData(ch.buildData());
      markModelChanged({ skipAutosave: true });
      window.dispatchEvent(new Event('iconic:project'));
      window.dispatchEvent(new Event('iconic:loaded'));
      window.dispatchEvent(new Event('iconic:fit2d'));
      return true;
    } catch (err) {
      alert(`Could not load challenge: ${err.message}`);
      return false;
    }
  };

  document.querySelectorAll('.home-challenge-btn').forEach(btn => {
    btn.addEventListener('click', () => launchChallenge(btn.dataset.challenge));
  });

  // A successful load (io.js) switches home → design view, deterministically.
  // Harmless if already in design view (showDesign is idempotent).
  window.addEventListener('iconic:loaded', () => showDesign());

  // HOME button inside design area — confirm before discarding unsaved work.
  document.getElementById('btn-go-home').addEventListener('click', () => {
    if (confirm('Leave design? Unsaved changes may be lost.')) showHome();
  });

  // Check for a ?challenge=<id> launch param (from Iconic Tutor handoff) or #share=...
  const urlChallenge = new URLSearchParams(location.search).get('challenge');
  if (urlChallenge && launchChallenge(urlChallenge)) {
    return;
  }

  // Check for a shared design link (#share=...) on boot; if valid, open it directly.
  readShareFromHash().then(shared => {
    if (!shared) { showHome(); return; }
    const existing = readDraft();
    if (existing && !confirm(`Open shared design? This will replace your autosaved draft ("${existing.name}").`)) {
      history.replaceState(null, '', location.pathname + location.search);
      showHome();
      return;
    }
    try {
      applyLoadedData(shared);
      history.replaceState(null, '', location.pathname + location.search);
      markModelChanged();
      window.dispatchEvent(new Event('iconic:project'));
      window.dispatchEvent(new Event('iconic:loaded'));
    } catch (err) {
      alert(`Could not open shared design link: ${err.message}`);
      showHome();
    }
  }).catch(err => {
    alert(`Could not decode shared design link: ${err.message}`);
    showHome();
  });
}
