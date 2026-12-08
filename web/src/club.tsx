import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { useAuth } from './auth';
import type { Club, Field, Member, Team } from '@shared/model';

export interface WithId<T> {
  id: string;
  data: T;
}

interface ClubState {
  clubId: string;
  club: Club | null;
  fields: WithId<Field>[];
  teams: WithId<Team>[];
  member: Member | null;
  loading: boolean;
  notFound: boolean;
  isAdmin: boolean;
  /** Lag brukeren kan booke for */
  myTeams: WithId<Team>[];
  fieldById: Map<string, Field>;
  teamById: Map<string, Team>;
}

const Ctx = createContext<ClubState | null>(null);

export function ClubProvider({ clubId, children }: { clubId: string; children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [club, setClub] = useState<Club | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [fields, setFields] = useState<WithId<Field>[]>([]);
  const [teams, setTeams] = useState<WithId<Team>[]>([]);
  const [member, setMember] = useState<Member | null>(null);
  const [memberLoaded, setMemberLoaded] = useState(false);
  const [loaded, setLoaded] = useState({ club: false, fields: false, teams: false });

  useEffect(() => {
    setLoaded({ club: false, fields: false, teams: false });
    const u1 = onSnapshot(doc(db, 'clubs', clubId), (s) => {
      setClub(s.exists() ? (s.data() as Club) : null);
      setNotFound(!s.exists());
      setLoaded((l) => ({ ...l, club: true }));
    }, () => { setNotFound(true); setLoaded((l) => ({ ...l, club: true })); });
    const u2 = onSnapshot(collection(db, 'clubs', clubId, 'fields'), (s) => {
      setFields(s.docs.map((d) => ({ id: d.id, data: d.data() as Field })).sort((a, b) => a.data.order - b.data.order));
      setLoaded((l) => ({ ...l, fields: true }));
    });
    const u3 = onSnapshot(collection(db, 'clubs', clubId, 'teams'), (s) => {
      setTeams(s.docs.map((d) => ({ id: d.id, data: d.data() as Team })).sort((a, b) => a.data.order - b.data.order || a.data.name.localeCompare(b.data.name, 'nb')));
      setLoaded((l) => ({ ...l, teams: true }));
    });
    return () => { u1(); u2(); u3(); };
  }, [clubId]);

  useEffect(() => {
    setMemberLoaded(false);
    if (!user) { setMember(null); setMemberLoaded(true); return; }
    return onSnapshot(doc(db, 'clubs', clubId, 'members', user.uid),
      (s) => { setMember(s.exists() ? (s.data() as Member) : null); setMemberLoaded(true); },
      () => { setMember(null); setMemberLoaded(true); });
  }, [clubId, user]);

  // Bruk klubbens farge i hele appen.
  useEffect(() => {
    if (club?.primaryColor) document.documentElement.style.setProperty('--brand', club.primaryColor);
    document.title = club ? `${club.shortName ?? club.name} · Banebooking` : 'Klubbhuset';
  }, [club]);

  const value = useMemo<ClubState>(() => {
    const isAdmin = member?.role === 'admin';
    const activeTeams = teams.filter((t) => t.data.active);
    return {
      clubId, club, fields, teams, member,
      loading: !loaded.club || !loaded.fields || !loaded.teams || !memberLoaded || authLoading,
      notFound,
      isAdmin,
      myTeams: isAdmin ? activeTeams : activeTeams.filter((t) => member?.teamIds.includes(t.id)),
      fieldById: new Map(fields.map((f) => [f.id, f.data])),
      teamById: new Map(teams.map((t) => [t.id, t.data])),
    };
  }, [clubId, club, fields, teams, member, loaded, notFound, memberLoaded, authLoading]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useClub(): ClubState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useClub må brukes inni ClubProvider');
  return v;
}
