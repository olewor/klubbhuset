// Visning av sponsorer: rad med logoer på lagsiden, og én om gangen på infoskjermen.
import { useEffect, useState } from 'react';
import { collection, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { SPONSOR_ROTATE_SECONDS, sponsorsFor, type Sponsor } from '@shared/sponsors';

type Item = Sponsor & { id: string };

/** Aktive sponsorer for klubben. live = følg endringer (infoskjermen står på lenge). */
export function useSponsors(clubId: string, live = false): Item[] {
  const [list, setList] = useState<Item[]>([]);
  useEffect(() => {
    const q = query(collection(db, 'clubs', clubId, 'sponsors'), where('active', '==', true));
    const map = (docs: { id: string; data: () => unknown }[]) => docs.map((d) => ({ id: d.id, ...(d.data() as Sponsor) }));
    if (live) return onSnapshot(q, (s) => setList(map(s.docs)), () => setList([]));
    let gone = false;
    getDocs(q).then((s) => { if (!gone) setList(map(s.docs)); }).catch(() => {});
    return () => { gone = true; };
  }, [clubId, live]);
  return list;
}

function Logo({ s, big }: { s: Item; big?: boolean }) {
  const inner = s.logoUrl ? <img src={s.logoUrl} alt={s.name} /> : <span className="sponsor-name">{s.name}</span>;
  if (big || !s.url) return <div className="sponsor-logo">{inner}</div>;
  return <a className="sponsor-logo" href={s.url} target="_blank" rel="noopener noreferrer sponsored" title={s.name}>{inner}</a>;
}

/** Sponsorer nederst på lagsiden: lagets egne først, så klubbens. */
export function TeamSponsors({ clubId, teamId, teamName }: { clubId: string; teamId: string; teamName: string }) {
  const { team, club } = sponsorsFor(useSponsors(clubId), teamId);
  if (team.length === 0 && club.length === 0) return null;
  return (
    <section className="card sponsors" aria-label="Sponsorer">
      {team.length > 0 && <>
        <h2>{teamName} støttes av</h2>
        <div className="sponsor-row">{team.map((s) => <Logo key={s.id} s={s} />)}</div>
      </>}
      {club.length > 0 && <>
        <h2 className={team.length ? 'small muted' : undefined}>Klubbens samarbeidspartnere</h2>
        <div className="sponsor-row">{club.map((s) => <Logo key={s.id} s={s} />)}</div>
      </>}
    </section>
  );
}

/** Infoskjermen: én sponsor om gangen, byttes hvert 8. sekund. */
export function ScreenSponsors({ clubId, teamName }: { clubId: string; teamName: (id: string) => string | undefined }) {
  const all = useSponsors(clubId, true).sort((a, b) => a.order - b.order);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (all.length < 2) return;
    const t = window.setInterval(() => setI((x) => x + 1), SPONSOR_ROTATE_SECONDS * 1000);
    return () => window.clearInterval(t);
  }, [all.length]);
  if (all.length === 0) return null;
  const s = all[i % all.length];
  const teams = s.teamIds.map(teamName).filter(Boolean).join(', ');
  return (
    <div className="screen-sponsor" aria-live="off">
      <span className="lbl">{teams ? `Støtter ${teams}` : 'Takk til våre sponsorer'}</span>
      <Logo key={s.id} s={s} big />
    </div>
  );
}
