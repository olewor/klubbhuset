// Sponsorer: bare visning (logo, navn og lenke) på infoskjermen og lagsidene. Ingen avtaleoppfølging.
import type { EpochMs } from './model';

/** clubs/{clubId}/sponsors/{id} */
export interface Sponsor {
  name: string;
  /** Liten logo som data-URL (skaleres ned i nettleseren) */
  logoUrl: string;
  /** Nettside, https:// */
  url?: string;
  /** Lagene sponsoren støtter. Tom = hele klubben. */
  teamIds: string[];
  active: boolean;
  order: number;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

/** Sekunder hver sponsor vises på infoskjermen */
export const SPONSOR_ROTATE_SECONDS = 8;

/** Sponsorene som vises for et lag: lagets egne først, så klubbens. */
export function sponsorsFor<T extends Pick<Sponsor, 'teamIds' | 'active' | 'order'>>(list: T[], teamId?: string): { team: T[]; club: T[] } {
  const active = list.filter((s) => s.active).sort((a, b) => a.order - b.order);
  return {
    team: teamId ? active.filter((s) => s.teamIds.includes(teamId)) : [],
    club: active.filter((s) => s.teamIds.length === 0),
  };
}

export const validSponsorUrl = (v: string) => !v || /^https:\/\/[^\s]+\.[^\s]+$/.test(v.trim());
