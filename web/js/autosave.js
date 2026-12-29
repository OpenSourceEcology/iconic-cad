// =====================================================
// AUTOSAVE — localStorage draft persistence for the home designer.
// Pure storage wrapper; fails silently when localStorage is unavailable
// (private browsing, quota exceeded, or Node test environment).
// =====================================================
import { serializeDoc } from './serialize.js';

export const AUTOSAVE_KEY = 'iconic.cad.autosave.v2';

function storage() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

export function saveDraft(doc) {
  const s = storage();
  if (!s || !doc) return false;
  if (!doc.entities || doc.entities.length === 0) {
    try { s.removeItem(AUTOSAVE_KEY); } catch { /* ignore */ }
    return false;
  }
  try {
    const payload = {
      savedAt: new Date().toISOString(),
      data: serializeDoc(doc, false),
    };
    s.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function readDraft() {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.data || !Array.isArray(parsed.data.entities) || parsed.data.entities.length === 0) {
      return null;
    }
    return {
      savedAt: parsed.savedAt || null,
      data: parsed.data,
      name: parsed.data.project?.name || 'Untitled Eco Home',
      count: parsed.data.entities.filter(e => e.kind !== 'foundation').length,
    };
  } catch {
    return null;
  }
}

export function clearDraft() {
  const s = storage();
  if (!s) return;
  try { s.removeItem(AUTOSAVE_KEY); } catch { /* ignore */ }
}
