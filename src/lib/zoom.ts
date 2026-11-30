export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

export function clampZoom(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value)) * 10) / 10;
}

export function zoomForKey(key: string, code: string, current: number): number | null {
  if (key === "=" || key === "+") return stepZoom(current, 1);
  if (key === "-" || key === "_") return stepZoom(current, -1);
  if (key === "0" || code === "Digit0" || code === "Numpad0") return 1;
  return null;
}

export function stepZoom(current: number, direction: 1 | -1): number {
  return clampZoom(current + direction * ZOOM_STEP);
}
