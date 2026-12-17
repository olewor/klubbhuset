import { FormEvent, useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { api } from '../api';
import { useRun } from '../useRun';
import {
  AI_DEFAULT_MODEL, AI_KEY_URL, AI_PROVIDERS, AI_PROVIDER_LABEL, AI_PROVIDER_SHORT, type AiProvider, type AiSettings, type Billing,
} from '@shared/subscription';

/**
 * Klubbens egen AI-nøkkel for AI-forslag til fordeling av treningstider, under Admin → Innstillinger.
 * Nøkkelen sendes til serveren og vises aldri igjen, bare de siste tegnene.
 */
export function AiKeyCard({ clubId }: { clubId: string }) {
  const [b, setB] = useState<Billing | null>(null);
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [provider, setProvider] = useState<AiProvider>('anthropic');
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const { busy, run } = useRun();
  useEffect(() => onSnapshot(doc(db, 'billing', clubId), (s) => setB(s.exists() ? (s.data() as Billing) : null), () => setB(null)), [clubId]);
  useEffect(() => onSnapshot(doc(db, 'aiSettings', clubId), (s) => {
    const d = s.exists() ? (s.data() as AiSettings) : null;
    setAi(d);
    if (d) setProvider(d.provider);
    setModel(d?.model ?? '');
  }, () => setAi(null)), [clubId]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.setClubAiKey({ clubId, provider, key, model: model.trim() || null });
      setKey('');
    }, 'AI-nøkkelen er lagret');
  };
  const remove = () => {
    if (!confirm('Fjerne klubbens AI-nøkkel? AI-forslag virker ikke før dere legger inn en ny.')) return;
    void run(() => api.setClubAiKey({ clubId, key: null }), 'AI-nøkkelen er fjernet');
  };

  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h2>AI-forslag til treningstider</h2>
      <p style={{ margin: 0 }}>
        Klubben bruker sin egen konto hos Claude, ChatGPT eller Gemini når dere lager AI-forslag til fordeling av treningstider.
        Bruken betales av klubben hos leverandøren, vanligvis noen kroner per forslag. Bare lagnavn, banenavn og tider sendes, ingen personopplysninger.
      </p>
      {ai ? (
        <p style={{ margin: 0 }}>
          <strong>Nøkkel lagt inn:</strong> {AI_PROVIDER_LABEL[ai.provider]}, {ai.keyHint}
          {ai.model ? `, modell ${ai.model}` : ''}.
        </p>
      ) : b?.platformAi ? (
        <p style={{ margin: 0 }}>Klubben bruker Lagtids nøkkel til Claude. Dere kan legge inn egen nøkkel i stedet.</p>
      ) : (
        <p style={{ margin: 0 }} className="muted">Ingen nøkkel lagt inn. «Lag forslag» virker uten AI.</p>
      )}
      <form className="stack" onSubmit={save}>
        <div className="grid-2">
          <label className="field">Leverandør
            <select value={provider} onChange={(e) => setProvider(e.target.value as AiProvider)}>
              {AI_PROVIDERS.map((p) => <option key={p} value={p}>{AI_PROVIDER_LABEL[p]}</option>)}
            </select>
          </label>
          <label className="field">Modell (valgfritt)
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={AI_DEFAULT_MODEL[provider]} autoComplete="off" spellCheck={false} />
          </label>
        </div>
        <label className="field">API-nøkkel fra {AI_PROVIDER_SHORT[provider]}
          <input type="password" required value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false}
            placeholder={ai ? 'Lim inn ny nøkkel for å bytte' : 'Lim inn nøkkelen'} />
        </label>
        <p className="small muted" style={{ margin: 0 }}>
          Lag nøkkelen på <a href={AI_KEY_URL[provider]} target="_blank" rel="noreferrer">{new URL(AI_KEY_URL[provider]).host}</a>.
          Et vanlig abonnement (som ChatGPT Plus eller Claude Pro) gir ikke API-nøkkel; det er en egen konto med betaling etter bruk.
          Bare Lagtid-serveren kan lese nøkkelen, og den vises ikke igjen her.
        </p>
        <div className="row">
          <button className="primary" type="submit" disabled={busy || !key.trim()}>Lagre nøkkelen</button>
          {ai && <button type="button" className="danger" disabled={busy} onClick={remove}>Fjern nøkkelen</button>}
        </div>
      </form>
    </div>
  );
}
