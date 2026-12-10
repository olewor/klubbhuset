import { useState } from 'react';
import { doc, writeBatch } from 'firebase/firestore';
import { useAuth } from '../auth';
import { useClub, type WithId } from '../club';
import { useRun } from '../useRun';
import { db } from '../firebase';
import { parsePeople, type PersonRow } from '@shared/people';
import type { Invite, Member } from '@shared/model';

/** Importer lagledere fra regneark: lim inn navn, e-post og lag. Lager invitasjoner. */
export function PeopleImport({ members, invites }: { members: WithId<Member>[]; invites: WithId<Invite>[] }) {
  const { clubId, club, teams, teamById } = useClub();
  const { user } = useAuth();
  const { busy, run } = useRun();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<{ rows: PersonRow[]; errors: string[] } | null>(null);
  const memberByEmail = new Map(members.map((m) => [m.data.email?.toLowerCase(), m]));
  const inviteByEmail = new Map(invites.map((i) => [i.data.email, i]));
  const names = (ids: string[]) => ids.map((id) => teamById.get(id)?.name ?? id).join(', ') || '–';

  function read() {
    setParsed(parsePeople(text, teams.filter((t) => t.data.active).map((t) => ({ id: t.id, name: t.data.name })), club?.shortName ?? ''));
  }

  async function save() {
    if (!parsed) return;
    const ok = await run(async () => {
      const rows = parsed.rows;
      for (let i = 0; i < rows.length; i += 400) {
        const batch = writeBatch(db);
        for (const r of rows.slice(i, i + 400)) {
          const m = memberByEmail.get(r.email);
          if (m) {
            // Har allerede tilgang: legg bare til lagene. Rollen endres ikke.
            const teamIds = [...new Set([...m.data.teamIds, ...r.teamIds])];
            if (teamIds.length !== m.data.teamIds.length) batch.update(doc(db, 'clubs', clubId, 'members', m.id), { teamIds });
            continue;
          }
          const inv = inviteByEmail.get(r.email)?.data;
          batch.set(doc(db, 'clubs', clubId, 'invites', r.email), {
            email: r.email, name: r.name || inv?.name || '', role: inv?.role === 'admin' ? 'admin' : r.role,
            teamIds: [...new Set([...(inv?.teamIds ?? []), ...r.teamIds])],
            createdAt: inv?.createdAt ?? Date.now(), createdBy: inv?.createdBy ?? user!.uid,
          } satisfies Invite);
        }
        await batch.commit();
      }
    }, `${parsed.rows.length} personer er lagt til`);
    if (ok) { setText(''); setParsed(null); }
  }

  const unknown = [...new Set(parsed?.rows.flatMap((r) => r.unknownTeams) ?? [])];
  return (
    <div className="card">
      <h2>Importer fra regneark</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Kopier kolonnene fra Excel og lim inn her, med overskrifter som Navn, E-post og Lag (og eventuelt Rolle).
        Har en person flere lag, kan de stå på hver sin linje eller skilles med komma. Personene får tilgang første gang de logger inn med e-postadressen sin.
      </p>
      <textarea rows={6} value={text} onChange={(e) => { setText(e.target.value); setParsed(null); }} spellCheck={false}
        placeholder={'Navn\tE-post\tLag\nOla Nordmann\tola@example.no\tG14\nKari Hansen\tkari@example.no\tJ15, J16'} aria-label="Personer fra regneark" />
      <div className="row"><button className="small" disabled={!text.trim()} onClick={read}>Les inn</button></div>
      {parsed && (
        <>
          {parsed.errors.length > 0 && <div className="card warn small" style={{ padding: 12 }}>{parsed.errors.map((e) => <div key={e}>{e}</div>)}</div>}
          {unknown.length > 0 && <div className="card warn small" style={{ padding: 12 }}>Fant ikke disse lagene: {unknown.join(', ')}. Skriv navnet slik det står under Admin → Lag, eller legg til laget for hånd etterpå.</div>}
          {parsed.rows.length > 0 && (
            <>
              <div className="table-wrap">
                <table className="report">
                  <thead><tr><th>Navn</th><th>E-post</th><th>Lag</th><th>Status</th></tr></thead>
                  <tbody>
                    {parsed.rows.map((r) => (
                      <tr key={r.email}>
                        <td>{r.name || <span className="muted">–</span>}{r.role === 'admin' && <span className="pill" style={{ marginLeft: 6 }}>Baneansvarlig</span>}</td>
                        <td>{r.email}</td>
                        <td>{names(r.teamIds)}</td>
                        <td className="small">{memberByEmail.has(r.email) ? 'Har tilgang, får lagene lagt til' : inviteByEmail.has(r.email) ? 'Invitert fra før, oppdateres' : 'Ny'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="row">
                <button className="primary" disabled={busy} onClick={save}>Legg til {parsed.rows.length} {parsed.rows.length === 1 ? 'person' : 'personer'}</button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
