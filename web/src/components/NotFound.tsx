import { Link } from 'react-router';

/** Vises for adresser som ikke finnes, i stedet for en tom side. */
export function NotFound({ home, homeLabel }: { home: string; homeLabel: string }) {
  return (
    <div className="center-page">
      <div className="card stack" style={{ gap: 10, width: 'min(460px, 100%)' }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Fant ikke siden</h1>
        <p className="muted" style={{ margin: 0 }}>Adressen finnes ikke, eller lenken er gammel. Sjekk at den er skrevet riktig.</p>
        <div><Link className="btn primary" to={home}>{homeLabel}</Link></div>
      </div>
    </div>
  );
}
