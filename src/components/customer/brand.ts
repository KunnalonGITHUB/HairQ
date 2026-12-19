/**
 * Colour helpers for salon branding. Pure functions, safe on the server.
 *
 * Every salon picks its own brand colour, so text placed on or beside it is
 * chosen by contrast instead of assuming white always works.
 */

type Rgb = [number, number, number];

const INK: Rgb = [0x19, 0x14, 0x11];
const WHITE: Rgb = [255, 255, 255];

function parseHex(value: string | null | undefined): Rgb | null {
  const hex = (value ?? "").trim().replace(/^#/, "");
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

/** CSS variables for the customer app: text on the brand colour, and brand-tinted text on white. */
export function brandContrastVars(brandColor: string | null | undefined): Record<string, string> {
  const brand = parseHex(brandColor);
  if (!brand) return {};
  const fg = contrast(brand, WHITE) >= contrast(brand, INK) ? "#ffffff" : toHex(INK);
  // Darken the brand colour until it reads as text on white (WCAG AA, 4.5:1).
  let text: Rgb = brand;
  for (let step = 0; step < 20 && contrast(text, WHITE) < 4.5; step++) {
    text = text.map((v) => v * 0.9) as Rgb;
  }
  return { "--brand-fg": fg, "--brand-text": toHex(text) };
}
