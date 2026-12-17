import { FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { useAuth } from '../auth';
import { api } from '../api';
import { errorText } from '../firebase';
import { Spinner } from './ui';
import type { HelpMessage } from '@shared/platform';

const CHAT_KEY = 'lagtid.helpChat';

/** Hjelpeknapp i toppmenyen. Åpner AI-hjelpen og skjemaet for support. */
export function HelpButton({ clubId }: { clubId?: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="small help-btn" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Hjelp">
        <span aria-hidden="true" className="help-q">?</span><span className="help-label">Hjelp</span>
      </button>
      {open && createPortal(<HelpPanel clubId={clubId ?? null} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

interface SavedChat { chatId: string | null; messages: HelpMessage[] }

function loadChat(): SavedChat {
  try {
    const v = JSON.parse(sessionStorage.getItem(CHAT_KEY) ?? '') as SavedChat;
    if (Array.isArray(v.messages)) return v;
  } catch { /* ingen lagret samtale */ }
  return { chatId: null, messages: [] };
}

export function HelpPanel({ clubId, onClose }: { clubId: string | null; onClose: () => void }) {
  const { user } = useAuth();
  const ref = useRef<HTMLDialogElement>(null);
  const [chat, setChat] = useState<SavedChat>(loadChat);
  const [mode, setMode] = useState<'chat' | 'support'>(user ? 'chat' : 'support');

  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  useEffect(() => { sessionStorage.setItem(CHAT_KEY, JSON.stringify(chat)); }, [chat]);

  return (
    <dialog ref={ref} className="help-dialog" aria-labelledby="help-title" onClose={onClose} onCancel={onClose}>
      <div className="help-head">
        <h2 id="help-title">{mode === 'chat' ? 'Hjelp' : 'Kontakt support'}</h2>
        <button className="small" onClick={onClose}>Lukk</button>
      </div>
      {mode === 'chat' && user ? (
        <HelpChat clubId={clubId} chat={chat} setChat={setChat} onSupport={() => setMode('support')} />
      ) : (
        <SupportForm clubId={clubId} chat={chat.messages} onBack={user ? () => setMode('chat') : undefined} />
      )}
    </dialog>
  );
}

function HelpChat({ clubId, chat, setChat, onSupport }: {
  clubId: string | null;
  chat: SavedChat;
  setChat: (c: SavedChat) => void;
  onSupport: () => void;
}) {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat.messages.length, busy]);

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (q.length < 2 || busy) return;
    setBusy(true);
    setError('');
    const withQ = [...chat.messages, { role: 'user' as const, content: q }];
    setChat({ ...chat, messages: withQ });
    setQuestion('');
    try {
      const r = await api.askHelp({ question: q, chatId: chat.chatId, clubId });
      setChat({ chatId: r.chatId, messages: [...withQ, { role: 'assistant', content: r.answer }] });
    } catch (err) {
      setChat({ ...chat, messages: chat.messages });
      setQuestion(q);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="help-body">
      <div className="help-log" aria-live="polite">
        {chat.messages.length === 0 && (
          <div className="help-msg assistant">
            Spør om hvordan du bruker Lagtid, for eksempel «Hvordan booker jeg en fast trening?» eller «Hvordan melder foreldre seg på dugnad?».
          </div>
        )}
        {chat.messages.map((m, i) => (
          <div key={i} className={`help-msg ${m.role}`}>
            <span className="sr-only">{m.role === 'user' ? 'Du:' : 'Hjelpen:'} </span>{m.content}
          </div>
        ))}
        {busy && <div className="help-msg assistant"><Spinner /> Skriver svar …</div>}
        <div ref={end} />
      </div>
      {error && <p className="help-error" role="alert">{error}</p>}
      <form className="help-ask" onSubmit={ask}>
        <label className="sr-only" htmlFor="help-q">Spørsmål</label>
        <textarea
          id="help-q" value={question} maxLength={1500} rows={2} placeholder="Skriv spørsmålet ditt"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(e); } }}
        />
        <button className="primary" type="submit" disabled={busy || question.trim().length < 2}>Spør</button>
      </form>
      <div className="help-foot">
        <button className="small" onClick={onSupport}>Send til support</button>
        {chat.messages.length > 0 && <button className="small" onClick={() => setChat({ chatId: null, messages: [] })}>Ny samtale</button>}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Svarene lages av AI og kan være feil. Hjelpen ser ikke klubbens data. Ikke skriv personopplysninger.
        Samtalen lagres i 90 dager, så vi kan gjøre hjelpen bedre.
      </p>
    </div>
  );
}

function SupportForm({ clubId, chat, onBack }: { clubId: string | null; chat: HelpMessage[]; onBack?: () => void }) {
  const { user } = useAuth();
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [withChat, setWithChat] = useState(chat.length > 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.createSupportTicket({ message, clubId, ...(user ? {} : { email, name }), ...(withChat ? { chat } : {}) });
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="help-body">
        <p className="card ok" role="status" style={{ margin: 0 }}>Takk! Saken er sendt. Du får svar på e-post{user?.email ? ` til ${user.email}` : ''}.</p>
        {onBack && <button className="small" onClick={onBack}>Tilbake til hjelpen</button>}
      </div>
    );
  }
  return (
    <form className="help-body" onSubmit={send}>
      <p style={{ margin: 0 }}>
        Beskriv hva du trenger hjelp med. Gjelder det baner, lag eller tilgang i klubben, kan det være raskere å spørre baneansvarlig i klubben.
      </p>
      {!user && (
        <>
          <label className="field">Navn<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={100} /></label>
          <label className="field">E-post (vi svarer hit)<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={200} /></label>
          <p className="small muted" style={{ margin: 0 }}>
            Logget inn kan du også spørre AI-hjelpen. <Link to={`/logg-inn?neste=${encodeURIComponent(location.pathname)}`}>Logg inn</Link>
          </p>
        </>
      )}
      <label className="field">Melding<textarea required value={message} onChange={(e) => setMessage(e.target.value)} maxLength={4000} rows={5} /></label>
      {chat.length > 0 && (
        <label className="check"><input type="checkbox" checked={withChat} onChange={(e) => setWithChat(e.target.checked)} />Ta med samtalen med hjelpen</label>
      )}
      {error && <p className="help-error" role="alert">{error}</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy || message.trim().length < 5}>{busy ? 'Sender …' : 'Send'}</button>
        {onBack && <button type="button" onClick={onBack}>Tilbake</button>}
      </div>
      <p className="small muted" style={{ margin: 0 }}>Vi bruker opplysningene bare til å svare deg, og sletter saken når den er avsluttet.</p>
    </form>
  );
}
