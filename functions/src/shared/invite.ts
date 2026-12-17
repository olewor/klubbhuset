// Tekst i invitasjonen som sendes på e-post når baneansvarlig legger til en person.
export const INVITE_RESEND_MINUTES = 5;
export const INVITE_DAILY_LIMIT = 200;

export function inviteMail(o: { clubName: string; name?: string; role: 'admin' | 'leader'; teamNames: string[]; url: string; inviter?: string }): { subject: string; text: string } {
  const rolle = o.role === 'admin' ? 'baneansvarlig' : `lagleder${o.teamNames.length ? ` for ${o.teamNames.join(', ')}` : ''}`;
  return {
    subject: `Du er invitert til ${o.clubName} i Lagtid`,
    text:
      `Hei${o.name ? ` ${o.name}` : ''}!\n\n` +
      `${o.inviter ? `${o.inviter} har gitt deg` : 'Du har fått'} tilgang til ${o.clubName} i Lagtid som ${rolle}.\n\n` +
      `Logg inn med denne e-postadressen, med Google eller med lenke på e-post:\n${o.url}\n\n` +
      `Lagtid brukes til banebooking, treningstider og dugnader i klubben.\n\nHilsen ${o.clubName}\n`,
  };
}
