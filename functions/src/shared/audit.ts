// Tekster til endringsloggen (Admin → Logg) for endringer som gjøres rett i databasen fra appen.
// Holdes som rene funksjoner så de kan testes uten Firebase.

export type AuditKind = 'fields' | 'teams' | 'dugnads' | 'keys' | 'members' | 'invites' | 'closures' | 'players';

type Doc = Record<string, unknown> | null;

export interface AuditContext {
  /** Navnet på den som gjorde endringen */
  who: string;
  /** Navn på banen (for stenginger) */
  fieldName?: string;
  /** Navn på laget (for spillere) */
  teamName?: string;
}

export interface AuditEntry {
  action: string;
  text: string;
}

const str = (d: Doc, k: string): string => (d && typeof d[k] === 'string' ? (d[k] as string) : '');

/** Felt som endres uten at det er en endring brukeren bryr seg om å se i loggen. */
const IGNORED = new Set(['updatedAt', 'updatedBy', 'order', 'taken', 'takenByTeam', 'sold', 'soldTotal', 'checks', 'lastSync']);

function changedKeys(before: Doc, after: Doc): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((k) => !IGNORED.has(k) && JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null));
}

const ROLE: Record<string, string> = { admin: 'baneansvarlig', leader: 'lagleder' };

/** Lager loggtekst for en endring, eller null når endringen ikke skal logges. */
export function describeChange(kind: AuditKind, before: Doc, after: Doc, ctx: AuditContext): AuditEntry | null {
  const { who } = ctx;
  const created = !before && !!after;
  const deleted = !!before && !after;
  if (!before && !after) return null;
  const changed = created || deleted ? [] : changedKeys(before, after);
  if (!created && !deleted && changed.length === 0) return null;

  switch (kind) {
    case 'fields':
    case 'teams': {
      const what = kind === 'fields' ? 'banen' : 'laget';
      const action = kind === 'fields' ? 'field' : 'team';
      const name = str(after, 'name') || str(before, 'name');
      if (created) return { action, text: `${who} opprettet ${what} «${name}».` };
      if (deleted) return { action, text: `${who} slettet ${what} «${name}».` };
      if (changed.includes('active') && after?.active === false) return { action, text: `${who} deaktiverte ${what} «${name}».` };
      if (changed.includes('active') && after?.active === true) return { action, text: `${who} aktiverte ${what} «${name}».` };
      if (changed.includes('name')) return { action, text: `${who} endret navn på ${what} «${str(before, 'name')}» til «${name}».` };
      return { action, text: `${who} endret ${what} «${name}».` };
    }
    case 'dugnads': {
      const title = str(after, 'title') || str(before, 'title');
      const day = str(after, 'day') || str(before, 'day');
      if (created) return { action: 'dugnad', text: `${who} opprettet dugnaden «${title}» (${day}).` };
      if (deleted) return { action: 'dugnad', text: `${who} slettet dugnaden «${title}» (${day}).` };
      return { action: 'dugnad', text: `${who} endret dugnaden «${title}» (${day}).` };
    }
    case 'keys': {
      const label = str(after, 'label') || str(before, 'label');
      if (created) return { action: 'key', text: `${who} registrerte nøkkelen «${label}»${str(after, 'holderName') ? ` hos ${str(after, 'holderName')}` : ''}.` };
      if (deleted) return { action: 'key', text: `${who} slettet nøkkelen «${label}».` };
      if (changed.includes('returnedDay') && str(after, 'returnedDay')) return { action: 'key', text: `${who} registrerte at nøkkelen «${label}» er levert.` };
      if (changed.includes('holderName')) return { action: 'key', text: `${who} lånte ut nøkkelen «${label}» til ${str(after, 'holderName') || '(ingen)'}.` };
      return { action: 'key', text: `${who} endret nøkkelen «${label}».` };
    }
    case 'members':
    case 'invites': {
      const name = str(after, 'name') || str(before, 'name') || str(after, 'email') || str(before, 'email');
      const role = ROLE[str(after, 'role') || str(before, 'role')] ?? 'bruker';
      if (kind === 'invites') {
        if (created) return { action: 'invite', text: `${who} inviterte ${name} som ${role}.` };
        return null; // Invitasjoner slettes når de brukes; tilgangen logges på medlemmet.
      }
      if (created) return { action: 'member', text: `${name} fikk tilgang som ${role}.` };
      if (deleted) return { action: 'member', text: `${who} fjernet tilgangen til ${name}.` };
      if (changed.includes('role')) return { action: 'member', text: `${who} endret rollen til ${name} til ${role}.` };
      if (changed.includes('teamIds')) return { action: 'member', text: `${who} endret lagene til ${name}.` };
      if (changed.includes('titles')) return { action: 'member', text: `${who} endret rollene til ${name} på lagene.` };
      return null; // Navn o.l. endres av brukeren selv.
    }
    case 'closures': {
      // Nye stenginger logges når bookingene er flyttet (med antall), så her logges bare åpning.
      if (!deleted) return null;
      return { action: 'closure-removed', text: `${who} åpnet ${ctx.fieldName ?? 'banen'} igjen (${str(before, 'reason')}).` };
    }
    case 'players': {
      // Spillernavn skrives ikke i loggen (personvern). Bare hva som skjedde, og på hvilket lag.
      const team = ctx.teamName ? ` på ${ctx.teamName}` : '';
      if (created) return { action: 'player-add', text: `${who} la til spiller${team}.` };
      if (deleted) return { action: 'player-remove', text: `${who} fjernet spiller${team}.` };
      if (changed.includes('request')) {
        const r = after?.request;
        if (r === 'remove') return { action: 'player-request', text: `${who} ba om å fjerne spiller${team}.` };
        if (!r && before?.request === 'add') return { action: 'player-confirm', text: `${who} bekreftet ny spiller${team}.` };
        if (!r) return { action: 'player-request', text: `${who} trakk tilbake en forespørsel${team}.` };
      }
      if (changed.some((k) => k === 'name' || k === 'birthYear')) return { action: 'player-edit', text: `${who} endret spiller${team}.` };
      return null; // Avkrysninger, posisjon og «ute» logges ikke.
    }
  }
  return null;
}

/**
 * Mange like endringer på kort tid (f.eks. import av 20 spillere) slås sammen til én linje:
 * «la til 20 spillere på G2014». Gir teksten for et gitt antall.
 */
export function pluralizePlayers(text: string, count: number): string {
  if (count <= 1) return text;
  return text
    .replace('la til spiller', `la til ${count} spillere`)
    .replace('fjernet spiller', `fjernet ${count} spillere`)
    .replace('bekreftet ny spiller', `bekreftet ${count} nye spillere`)
    .replace('ba om å fjerne spiller', `ba om å fjerne ${count} spillere`)
    .replace('endret spiller', `endret ${count} spillere`)
    .replace('trakk tilbake en forespørsel', `trakk tilbake ${count} forespørsler`);
}
