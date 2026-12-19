/** Lane palette, tuned for the dark theme. A skill keeps its colour across reloads. */
export const PALETTE = [
  '#ff6a2b', '#ffb020', '#f3d27a', '#8fa9d8', '#2f9bb0', '#8a68d6',
  '#cf5f95', '#4a74e0', '#0a9396', '#dfe3ea', '#a6864e', '#7fc97f',
];
export const NEUTRAL = '#9aa1ab';

/** FNV-1a: small, stable, good enough to spread names across the palette. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function colorFor(name: string | undefined): string {
  if (!name) return NEUTRAL;
  return PALETTE[hashString(name) % PALETTE.length] ?? NEUTRAL;
}
