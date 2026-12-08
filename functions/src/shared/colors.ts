// Farger for grupper av lag og baner. Klubben velger farge per gruppe i innstillingene
// (Club.groupColors). Uten valg får gruppene farger fra paletten i den rekkefølgen de står.
// Paletten er fast, slik at tekst alltid har god nok kontrast (universell utforming).

export interface GroupColor {
  key: string;
  label: string;
  /** Bakgrunn for brikker og blokker */
  bg: string;
  /** Tekst på bg (kontrast minst 4.5:1) */
  ink: string;
  /** Sterk farge for striper og kanter */
  line: string;
}

export const GROUP_PALETTE: GroupColor[] = [
  { key: 'gronn', label: 'Grønn', bg: '#d6ebcf', ink: '#1c4a14', line: '#3f8a2e' },
  { key: 'bla', label: 'Blå', bg: '#d4e4f7', ink: '#123a66', line: '#2f6db5' },
  { key: 'oransje', label: 'Oransje', bg: '#fbe0c8', ink: '#6b3410', line: '#d0701f' },
  { key: 'lilla', label: 'Lilla', bg: '#e6dbf5', ink: '#3f2266', line: '#7a4cc2' },
  { key: 'turkis', label: 'Turkis', bg: '#cdeeea', ink: '#0d4a44', line: '#1f9488' },
  { key: 'rosa', label: 'Rosa', bg: '#f8d9e6', ink: '#6a1a3d', line: '#c2457c' },
  { key: 'gul', label: 'Gul', bg: '#f6ebb5', ink: '#5a4706', line: '#b89412' },
  { key: 'gra', label: 'Grå', bg: '#e3e5e1', ink: '#2e322d', line: '#7c8279' },
  { key: 'brun', label: 'Brun', bg: '#ecdccb', ink: '#4e3015', line: '#8f5e2c' },
  { key: 'marine', label: 'Marine', bg: '#d5d9ef', ink: '#1f2858', line: '#3d4a9e' },
  // Lagt til senere. Står sist så automatiske farger for eksisterende grupper ikke endres.
  { key: 'rod', label: 'Rød', bg: '#f8d0cc', ink: '#6b1510', line: '#d0342c' },
  { key: 'lysbla', label: 'Lys blå', bg: '#d3ecfb', ink: '#0f3b5c', line: '#4fa3dc' },
  { key: 'lysgronn', label: 'Lys grønn', bg: '#e3f4d5', ink: '#264d12', line: '#7cc04e' },
  { key: 'morkgronn', label: 'Mørk grønn', bg: '#2f6b26', ink: '#ffffff', line: '#173d11' },
  { key: 'morkgra', label: 'Mørk grå', bg: '#565c55', ink: '#ffffff', line: '#262a25' },
  { key: 'morkbla', label: 'Mørk blå', bg: '#25408f', ink: '#ffffff', line: '#101f52' },
];

const byKey = new Map(GROUP_PALETTE.map((c) => [c.key, c]));

export function paletteColor(key: string | undefined): GroupColor | undefined {
  return key ? byKey.get(key) : undefined;
}

/**
 * Fargenøkkelen for et lag: fargegruppen hvis laget har en (f.eks. «8–9 år»), ellers gruppen (f.eks. «Barn»).
 * Baner har bare gruppe.
 */
export function colorKey(item: { group?: string; colorGroup?: string }): string {
  return item.colorGroup?.trim() || item.group?.trim() || '';
}

/** Fargenøklene i den rekkefølgen de første gang forekommer (elementene er sortert fra før). Tomme tas ikke med. */
export function groupsInOrder(items: { group?: string; colorGroup?: string }[]): string[] {
  const out: string[] = [];
  for (const i of items) {
    const g = colorKey(i);
    if (g && !out.includes(g)) out.push(g);
  }
  return out;
}

/**
 * Farge for hver gruppe: klubbens valg der det finnes, ellers neste ledige farge i paletten.
 * Ledige farger deles ut i rekkefølge, slik at to grupper ikke får samme farge før paletten er brukt opp.
 * `avoid` er farger som brukes andre steder (f.eks. av lagene), og som automatiske valg hopper over så lenge det går.
 */
export function assignGroupColors(groups: string[], chosen: Record<string, string> = {}, avoid: Iterable<GroupColor> = []): Map<string, GroupColor> {
  const out = new Map<string, GroupColor>();
  const used = new Set<string>();
  const avoided = new Set([...avoid].map((c) => c.key));
  for (const g of groups) {
    const c = paletteColor(chosen[g]);
    if (c) { out.set(g, c); used.add(c.key); }
  }
  let i = 0;
  for (const g of groups) {
    if (out.has(g)) continue;
    const free = GROUP_PALETTE.filter((c) => !used.has(c.key));
    const best = free.filter((c) => !avoided.has(c.key));
    const c = best[0] ?? free[0] ?? GROUP_PALETTE[i++ % GROUP_PALETTE.length];
    out.set(g, c);
    used.add(c.key);
  }
  // Samme rekkefølge som gruppene.
  return new Map(groups.map((g) => [g, out.get(g)!]));
}

/** Relativ luminans etter WCAG 2. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
