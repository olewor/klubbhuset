// Banedeler og tidsluker. Dobbeltbooking hindres ved at hver booking
// eier ett dokument per (bane, banedel, 15-minutters luke). Et luke-dokument
// kan bare finnes én gang, så to bookinger kan aldri holde samme luke.

import { PartCount, SLOT_MINUTES } from './model';

export const SLOT_MS = SLOT_MINUTES * 60 * 1000;
export const MAX_BOOKING_MS = 16 * 60 * 60 * 1000;

export function allParts(count: PartCount): number[] {
  return Array.from({ length: count }, (_, i) => i);
}

/** Tom liste betyr hele banen. Sorterer, fjerner duplikater og sjekker gyldighet. */
export function normalizeParts(count: PartCount, parts: number[] | undefined | null): number[] {
  if (!parts || parts.length === 0) return allParts(count);
  const uniq = Array.from(new Set(parts)).sort((a, b) => a - b);
  for (const p of uniq) {
    if (!Number.isInteger(p) || p < 0 || p >= count) {
      throw new Error(`Ugyldig banedel: ${p}`);
    }
  }
  return uniq;
}

export function isAligned(ms: number): boolean {
  return ms % SLOT_MS === 0;
}

export function validateRange(start: number, end: number): void {
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('Mangler start eller slutt.');
  if (!isAligned(start) || !isAligned(end)) throw new Error('Tider må være hele kvarter.');
  if (end <= start) throw new Error('Slutt må være etter start.');
  if (end - start > MAX_BOOKING_MS) throw new Error('En booking kan vare maks 16 timer.');
}

/** Rund ned/opp til nærmeste kvarter. */
export const floorSlot = (ms: number) => Math.floor(ms / SLOT_MS) * SLOT_MS;
export const ceilSlot = (ms: number) => Math.ceil(ms / SLOT_MS) * SLOT_MS;

export function slotId(fieldId: string, part: number, slotStartMs: number): string {
  return `${fieldId}_${part}_${slotStartMs / SLOT_MS}`;
}

export function slotIds(fieldId: string, parts: number[], start: number, end: number): string[] {
  const ids: string[] = [];
  for (const part of parts) {
    for (let t = start; t < end; t += SLOT_MS) ids.push(slotId(fieldId, part, t));
  }
  return ids;
}

export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function partsOverlap(a: number[], b: number[]): boolean {
  return a.some((p) => b.includes(p));
}

const QUARTER_NAMES = ['A øvre', 'B øvre', 'A nedre', 'B nedre'];

/** Lesbart navn på et utvalg banedeler, f.eks. «Hel», «Halv A», «Kvart B nedre». */
export function partsLabel(count: PartCount, parts: number[]): string {
  const p = normalizeParts(count, parts);
  if (p.length === count) return 'Hel';
  if (count === 2) return p[0] === 0 ? 'Halv A' : 'Halv B';
  if (count === 4) {
    const key = p.join(',');
    if (key === '0,2') return 'Halv A';
    if (key === '1,3') return 'Halv B';
    if (key === '0,1') return 'Øvre halvdel';
    if (key === '2,3') return 'Nedre halvdel';
    if (p.length === 1) return `Kvart ${QUARTER_NAMES[p[0]]}`;
    return `${p.length} kvarter`;
  }
  return 'Hel';
}

/** Rekkefølgen banedelene vises i som kolonner, slik at halvbaner ligger ved siden av hverandre. */
export function displayOrder(count: PartCount): number[] {
  if (count === 4) return [0, 2, 1, 3];
  return allParts(count);
}

export function partColumnLabel(count: PartCount, part: number): string {
  if (count === 1) return 'Hel';
  if (count === 2) return part === 0 ? 'A' : 'B';
  return ['A1', 'B1', 'A2', 'B2'][part];
}

/** Som partsLabel, men med liten forbokstav: «halv A», «hel». */
export function partsLabelLower(count: PartCount, parts: number[]): string {
  const l = partsLabel(count, parts);
  return l.charAt(0).toLowerCase() + l.slice(1);
}
