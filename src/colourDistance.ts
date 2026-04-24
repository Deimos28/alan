// ---------------------------------------------------------------------------
// CIEDE2000 perceptual colour distance between palette tokens.
//
// Used by the heterogeneous lifted edge rendering (spec §11.5, Annex A.4,
// Annex A.7) to pick the two most visually distinct colours among the
// underlying edges when their styles disagree.
//
// All 16² = 256 pairs (120 distinct) are precomputed at module load into a
// lookup table keyed by token pair, so every runtime query is O(1). The
// computation is well under a millisecond.
//
// The CIEDE2000 formula is the 2001 CIE standard; this implementation
// follows the reference derivation in Sharma, Wu, Dalal,
// "The CIEDE2000 Color-Difference Formula" (2005), and matches the
// public-domain JS reference at github.com/michel-leonard/ciede2000-color-matching
// to within floating-point tolerance.
// ---------------------------------------------------------------------------

import { PALETTE } from "./styling";
import type { ColourToken } from "./styling";

// ---------------------------------------------------------------------------
// sRGB hex → CIE Lab (D65, 2° observer)
// ---------------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.startsWith("#") ? hex.slice(1) : hex;
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return [r, g, b];
}

/** sRGB gamma expansion to linear RGB. */
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Linear sRGB → CIE XYZ, D65 reference white. */
function linearRgbToXyz(r: number, g: number, b: number): [number, number, number] {
  // sRGB → XYZ matrix (D65)
  const x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
  const z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041;
  return [x, y, z];
}

/** CIE XYZ (D65) → CIE L*a*b*. */
function xyzToLab(x: number, y: number, z: number): [number, number, number] {
  // D65 reference white
  const Xn = 0.95047, Yn = 1.0, Zn = 1.08883;
  const f = (t: number) =>
    t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + (16 / 116);
  const fx = f(x / Xn);
  const fy = f(y / Yn);
  const fz = f(z / Zn);
  const L = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const b = 200 * (fy - fz);
  return [L, a, b];
}

function hexToLab(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  const [xr, yg, zb] = [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
  const [x, y, z] = linearRgbToXyz(xr, yg, zb);
  return xyzToLab(x, y, z);
}

// ---------------------------------------------------------------------------
// CIEDE2000 Δ*E
//
// Given two Lab colours, returns the perceptual distance per the 2001 CIE
// standard. The formula is heavy but well-defined; comments mark each step
// so it can be cross-checked against the reference.
// ---------------------------------------------------------------------------

export function ciede2000(
  l1: number, a1: number, b1: number,
  l2: number, a2: number, b2: number,
): number {
  const deg2rad = (d: number) => (d * Math.PI) / 180;
  const rad2deg = (r: number) => (r * 180) / Math.PI;

  // Step 1 — compute C′ and h′
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);

  const hp = (a: number, bp: number): number => {
    if (a === 0 && bp === 0) return 0;
    const h = rad2deg(Math.atan2(bp, a));
    return h < 0 ? h + 360 : h;
  };
  const h1p = hp(a1p, b1);
  const h2p = hp(a2p, b2);

  // Step 2 — compute ΔL′, ΔC′, ΔH′
  const dLp = l2 - l1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p === 0) {
    dhp = 0;
  } else {
    const raw = h2p - h1p;
    if (Math.abs(raw) <= 180) dhp = raw;
    else if (raw > 180) dhp = raw - 360;
    else dhp = raw + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(deg2rad(dhp / 2));

  // Step 3 — compute Δ*E*00
  const Lpbar = (l1 + l2) / 2;
  const Cpbar = (C1p + C2p) / 2;
  let hpbar: number;
  if (C1p * C2p === 0) {
    hpbar = h1p + h2p;
  } else {
    const diff = Math.abs(h1p - h2p);
    if (diff <= 180) hpbar = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hpbar = (h1p + h2p + 360) / 2;
    else hpbar = (h1p + h2p - 360) / 2;
  }

  const T =
    1
    - 0.17 * Math.cos(deg2rad(hpbar - 30))
    + 0.24 * Math.cos(deg2rad(2 * hpbar))
    + 0.32 * Math.cos(deg2rad(3 * hpbar + 6))
    - 0.20 * Math.cos(deg2rad(4 * hpbar - 63));

  const dTheta = 30 * Math.exp(-Math.pow((hpbar - 275) / 25, 2));
  const Cpbar7 = Math.pow(Cpbar, 7);
  const Rc = 2 * Math.sqrt(Cpbar7 / (Cpbar7 + Math.pow(25, 7)));
  const Sl =
    1 + (0.015 * Math.pow(Lpbar - 50, 2)) / Math.sqrt(20 + Math.pow(Lpbar - 50, 2));
  const Sc = 1 + 0.045 * Cpbar;
  const Sh = 1 + 0.015 * Cpbar * T;
  const Rt = -Math.sin(deg2rad(2 * dTheta)) * Rc;

  const dE = Math.sqrt(
    Math.pow(dLp / Sl, 2) +
    Math.pow(dCp / Sc, 2) +
    Math.pow(dHp / Sh, 2) +
    Rt * (dCp / Sc) * (dHp / Sh),
  );
  return dE;
}

// ---------------------------------------------------------------------------
// Precomputed palette distance table
// ---------------------------------------------------------------------------

const TOKENS = Object.keys(PALETTE) as ColourToken[];
const LAB_BY_TOKEN = new Map<ColourToken, [number, number, number]>();
for (const tok of TOKENS) LAB_BY_TOKEN.set(tok, hexToLab(PALETTE[tok]));

const DIST_TABLE = new Map<string, number>();
for (let i = 0; i < TOKENS.length; i++) {
  for (let j = 0; j < TOKENS.length; j++) {
    const a = TOKENS[i];
    const b = TOKENS[j];
    const [l1, a1, b1] = LAB_BY_TOKEN.get(a)!;
    const [l2, a2, b2] = LAB_BY_TOKEN.get(b)!;
    DIST_TABLE.set(`${a}|${b}`, ciede2000(l1, a1, b1, l2, a2, b2));
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** O(1) lookup of the precomputed CIEDE2000 distance between two tokens. */
export function distance(a: ColourToken, b: ColourToken): number {
  return DIST_TABLE.get(`${a}|${b}`) ?? 0;
}

/**
 * Given a set of distinct palette colours, returns the two with the maximum
 * pairwise perceptual distance. Used by §11.5 to pick the stripe colours for
 * a heterogeneous lifted edge. For a single colour, returns it twice. Result
 * order within the pair is deterministic (ascending by token name) so
 * rendering is stable across re-renders.
 */
export function mostDistinctPair(colours: readonly ColourToken[]): [ColourToken, ColourToken] {
  const distinct = [...new Set(colours)];
  if (distinct.length === 0) return ["slate", "slate"]; // degenerate
  if (distinct.length === 1) return [distinct[0], distinct[0]];
  let best: [ColourToken, ColourToken] = [distinct[0], distinct[1]];
  let bestD = -1;
  for (let i = 0; i < distinct.length; i++) {
    for (let j = i + 1; j < distinct.length; j++) {
      const d = distance(distinct[i], distinct[j]);
      if (d > bestD) {
        bestD = d;
        best = distinct[i] < distinct[j]
          ? [distinct[i], distinct[j]]
          : [distinct[j], distinct[i]];
      }
    }
  }
  return best;
}
