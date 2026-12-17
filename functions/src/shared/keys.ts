// Nøkler og tilgang: hvem har nøkkel eller brikke til hvilken garderobe, bod eller dør,
// når de fikk den, og når den skal leveres tilbake. Bare navn lagres, ingen kontaktinfo.
import type { EpochMs } from './model';

/** clubs/{clubId}/keys/{id} */
export interface ClubKey {
  /** Hva nøkkelen går til, f.eks. «Garderobe 3» eller «Bod ved kunstgresset» */
  label: string;
  /** Nummer på nøkkel eller brikke */
  code?: string;
  /** Hvem som har den nå (tom når den er levert og ikke lånt ut igjen) */
  holderName: string;
  /** Brukeren som har den, hvis personen er med i Lagtid. Da ser personen nøkkelen på Min side. */
  holderUid?: string | null;
  teamId?: string | null;
  /** YYYY-MM-DD */
  issuedDay: string;
  /** YYYY-MM-DD: frist for å levere tilbake, f.eks. sesongslutt */
  dueDay?: string | null;
  /** YYYY-MM-DD: når den ble levert. Tom = ikke levert. */
  returnedDay?: string | null;
  note?: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export type KeyState = 'out' | 'overdue' | 'returned';

export function keyState(k: Pick<ClubKey, 'returnedDay' | 'dueDay'>, today: string): KeyState {
  if (k.returnedDay) return 'returned';
  return k.dueDay && k.dueDay < today ? 'overdue' : 'out';
}

export const KEY_STATE_LABEL: Record<KeyState, string> = { out: 'Utlevert', overdue: 'Over fristen', returned: 'Levert' };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Sjekker en nøkkel før lagring. Returnerer feilmeldinger på norsk. */
export function validateKey(k: Partial<ClubKey>): string[] {
  const e: string[] = [];
  if (!k.label?.trim()) e.push('Skriv hva nøkkelen går til.');
  if ((k.label ?? '').length > 80) e.push('Navnet på nøkkelen er for langt.');
  if ((k.code ?? '').length > 40) e.push('Nummeret er for langt.');
  if (!k.holderName?.trim() && !k.returnedDay) e.push('Skriv hvem som har nøkkelen.');
  if ((k.holderName ?? '').length > 80) e.push('Navnet er for langt.');
  if (!k.issuedDay || !DAY.test(k.issuedDay)) e.push('Velg når nøkkelen ble levert ut.');
  if (k.dueDay && (!DAY.test(k.dueDay) || (k.issuedDay && k.dueDay < k.issuedDay))) e.push('Fristen må være etter utleveringen.');
  if ((k.note ?? '').length > 300) e.push('Merknaden er for lang.');
  return e;
}

/** CSV for regneark (semikolon). */
export function keysCsv(keys: ClubKey[], teamName: (id: string) => string, today: string): string {
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = ['Nøkkel', 'Nummer', 'Har den', 'Lag', 'Utlevert', 'Frist', 'Levert', 'Status', 'Merknad'];
  const rows = keys.map((k) => [k.label, k.code ?? '', k.holderName, k.teamId ? teamName(k.teamId) : '', k.issuedDay, k.dueDay ?? '', k.returnedDay ?? '', KEY_STATE_LABEL[keyState(k, today)], k.note ?? '']);
  return [head, ...rows].map((r) => r.map(esc).join(';')).join('\r\n') + '\r\n';
}
