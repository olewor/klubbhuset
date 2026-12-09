import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { useAuth } from './auth';
import type { Club, Field, Member, Team } from '@shared/model';
import { assignGroupColors, colorKey, groupsInOrder, type GroupColor } from '@shared/colors';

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
  /** Farge per fargegruppe for lag (eller gruppe når laget ikke har fargegruppe), og per banegruppe */
  teamGroupColors: Map<string, GroupColor>;
  fieldGroupColors: Map<string, GroupColor>;
  /** Fargen til lagets gruppe, eller undefined når laget ikke har gruppe */
  teamColor: (teamId: string | null | undefined) => GroupColor | undefined;
  fieldColor: (fieldId: string | null | undefined) => GroupColor | undefined;
}

/** CSS-variabler for en gruppefarge, til bruk i style={...}. */
export function colorVars(c: GroupColor | undefined): React.CSSProperties | undefined {
  return c ? ({ '--g-bg': c.bg, '--g-ink': c.ink, '--g-line': c.line } as React.CSSProperties) : undefined;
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
    const fieldById = new Map(fields.map((f) => [f.id, f.data]));
    const teamById = new Map(teams.map((t) => [t.id, t.data]));
    const teamGroupColors = assignGroupColors(groupsInOrder(teams.map((t) => t.data)), club?.groupColors?.teams);
    const fieldGroupColors = assignGroupColors(groupsInOrder(fields.map((f) => f.data)), club?.groupColors?.fields, teamGroupColors.values());
    return {
      clubId, club, fields, teams, member,
      loading: !loaded.club || !loaded.fields || !loaded.teams || !memberLoaded || authLoading,
      notFound,
      isAdmin,
      myTeams: isAdmin ? activeTeams : activeTeams.filter((t) => member?.teamIds.includes(t.id)),
      fieldById,
      teamById,
      teamGroupColors,
      fieldGroupColors,
      teamColor: (id) => { const t = id ? teamById.get(id) : undefined; const k = t ? colorKey(t) : ''; return k ? teamGroupColors.get(k) : undefined; },
      fieldColor: (id) => { const g = id ? fieldById.get(id)?.group?.trim() : undefined; return g ? fieldGroupColors.get(g) : undefined; },
    };
  }, [clubId, club, fields, teams, member, loaded, notFound, memberLoaded, authLoading]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useClub(): ClubState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useClub må brukes inni ClubProvider');
  return v;
}
