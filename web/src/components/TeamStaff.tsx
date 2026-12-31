import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useClub } from '../club';
import { staffForTeam, teamRoles, titleText } from '@shared/teamRoles';
import type { Staff } from '@shared/model';

/** Trenere, lagledere o.l. på laget. Vises bare for innloggede i klubben (navn, ingen kontaktinfo). */
export function TeamStaff({ teamId }: { teamId: string }) {
  const { clubId, club, isAdmin } = useClub();
  const [staff, setStaff] = useState<Staff[] | null>(null);
  useEffect(() => onSnapshot(query(collection(db, 'clubs', clubId, 'staff'), where('teamIds', 'array-contains', teamId)),
    (s) => setStaff(s.docs.map((d) => d.data() as Staff)), () => setStaff([])), [clubId, teamId]);
  if (staff === null) return null;
  const list = staffForTeam(staff, teamId, teamRoles(club));
  return (
    <div className="card">
      <h2>Trenere og ledere</h2>
      {list.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Ingen er lagt inn for laget ennå.</p> : (
        <ul className="list">
          {list.map((p, i) => (
            <li key={i} className="spread">
              <strong>{p.name}</strong>
              <span className="small muted">{titleText(p.titles, p.role === 'admin' ? 'Baneansvarlig' : 'Lagleder')}</span>
            </li>
          ))}
        </ul>
      )}
      {isAdmin && <p className="small muted" style={{ margin: 0 }}>Legg til eller endre under <Link to={`/c/${clubId}/admin?fane=personer`}>Admin → Personer</Link>.</p>}
    </div>
  );
}
