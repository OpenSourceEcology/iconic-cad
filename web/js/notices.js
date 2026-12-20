import { manifestSystemNames } from './systems.js';

let _noticeTimer = null;

export function showNotice(message) {
  const el = document.getElementById('trade-toast');
  if (!el) {
    if (typeof alert === 'function') alert(message);
    return;
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(_noticeTimer);
  _noticeTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// Notice for a tool a manifest system (VCS-12, OBI greenhouse) leaves disabled.
export function showSystemDisabled(feature) {
  showNotice(`${feature} is disabled for ${manifestSystemNames().notice}.`);
}
