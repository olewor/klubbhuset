// Kontaktskjemaet på produktsiden (lagtid.no). Ren validering, uten Firebase.

export interface ContactMessage {
  name: string;
  email: string;
  club: string;
  message: string;
}

export type ContactResult =
  | { ok: true; value: ContactMessage }
  | { ok: false; error: string }
  | { ok: 'spam' };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** Sjekker innsendt skjema. Feltet «website» er en felle for roboter og skal være tomt. */
export function parseContact(body: unknown): ContactResult {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (text(b.website, 200)) return { ok: 'spam' };
  const value: ContactMessage = {
    name: text(b.name, 100),
    email: text(b.email, 200).toLowerCase(),
    club: text(b.club, 150),
    message: text(b.message, 4000),
  };
  if (!value.name) return { ok: false, error: 'Skriv navnet ditt.' };
  if (!EMAIL.test(value.email)) return { ok: false, error: 'Skriv en gyldig e-postadresse.' };
  if (value.message.length < 5) return { ok: false, error: 'Skriv en kort melding.' };
  return { ok: true, value };
}
