/**
 * Height of the phone bottom sheet as a fraction of the screen (0..1).
 * A plain mutable object so the camera rig can read it every frame without
 * re-rendering React; the drawer writes it while being dragged.
 */
export const SHEET_MIN = 0.18;
export const SHEET_MAX = 0.82;
export const SHEET_DEFAULT = 0.36;
const KEY = 'coliva.drawer.frac.v1';

export const drawerSheet = { frac: SHEET_DEFAULT };

export function clampSheet(v: number): number {
  return Math.min(SHEET_MAX, Math.max(SHEET_MIN, v));
}

export function loadSheet(): number {
  try {
    const raw = window.localStorage.getItem(KEY);
    const v = raw === null ? NaN : parseFloat(raw);
    if (Number.isFinite(v)) drawerSheet.frac = clampSheet(v);
  } catch {
    /* storage unavailable */
  }
  return drawerSheet.frac;
}

export function saveSheet(v: number): void {
  drawerSheet.frac = clampSheet(v);
  try {
    window.localStorage.setItem(KEY, String(drawerSheet.frac));
  } catch {
    /* storage unavailable */
  }
}
