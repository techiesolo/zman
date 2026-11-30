export const KV_KEY_DEFAULT = 1 / 2.4;
export const KV_KEY_MIN = 0.15;
export const KV_KEY_MAX = 0.85;

export function clampKvKey(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return KV_KEY_DEFAULT;
  return Math.min(KV_KEY_MAX, Math.max(KV_KEY_MIN, value));
}

export function kvKeyFromPointer(clientX: number, left: number, width: number, lead: number, trail: number): number {
  const usable = width - lead - trail;
  if (!(usable > 0)) return KV_KEY_DEFAULT;
  return clampKvKey((clientX - left - lead) / usable);
}
