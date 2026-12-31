// Dra bookinger i kalenderen med mus: midt på flytter hele økta, topp- og bunnkanten endrer start og slutt.
// I ukevisningen kan økta også dras til en annen dag (en celle med data-day i samme rad).
// Lagres med moveBooking, så bare denne gangen endres, også når bookingen er del av en serie.
// På berøringsskjerm brukes «Endre tid» i stedet, så dra ikke stjeler rullingen.
import { useEffect, useRef, useState } from 'react';
import type { Booking } from '@shared/model';
import { dayStart, formatDayShort, formatRange } from '@shared/time';
import { useClub, type WithId } from '../club';
import { api } from '../api';
import { errorText } from '../firebase';
import { useToast } from './ui';

type Mode = 'move' | 'start' | 'end';
interface Drag { id: string; mode: Mode; deltaMin: number; day: string; saving?: boolean }

const MIN_MS = 60000;
/** Avstand fra kanten (px) som gir strekking i stedet for flytting. */
const EDGE_PX = 7;

/** Ny start og slutt for en booking som dras. Ren funksjon, så den kan testes. */
export function draggedTimes(b: Pick<Booking, 'start' | 'end' | 'day'>, mode: Mode, deltaMin: number, day: string): { start: number; end: number; day: string } {
  const base = dayStart(b.day);
  let s = Math.round((b.start - base) / MIN_MS);
  let e = Math.round((b.end - base) / MIN_MS);
  if (mode === 'move') {
    const len = e - s;
    s = Math.max(0, Math.min(24 * 60 - len, s + deltaMin));
    e = s + len;
  } else if (mode === 'start') {
    s = Math.max(0, Math.min(e - 15, s + deltaMin));
  } else {
    e = Math.min(24 * 60, Math.max(s + 15, e + deltaMin));
  }
  const d = mode === 'move' ? day : b.day;
  const nb = dayStart(d);
  return { start: nb + s * MIN_MS, end: nb + e * MIN_MS, day: d };
}

export function useBookingDrag({ pxPerHour, enabled }: { pxPerHour: number; enabled: boolean }) {
  const { clubId, member, isAdmin } = useClub();
  const toast = useToast();
  const [drag, setDrag] = useState<Drag | null>(null);
  const suppressClick = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const canDrag = (b: Booking) =>
    enabled && !!member && (isAdmin || (!!b.teamId && member.teamIds.includes(b.teamId)))
    && (b.status === 'confirmed' || b.status === 'pending') && b.source !== 'fiks' && b.end > Date.now();

  const modeAt = (el: HTMLElement, clientY: number): Mode => {
    const r = el.getBoundingClientRect();
    const edge = Math.min(EDGE_PX, r.height / 4);
    return clientY - r.top < edge ? 'start' : r.bottom - clientY < edge ? 'end' : 'move';
  };

  async function commit(b: WithId<Booking>, t: { start: number; end: number; day: string }) {
    if (t.start === b.data.start && t.end === b.data.end) { setDrag(null); return; }
    if (t.start < Date.now()) { toast('Den tiden har allerede vært.'); setDrag(null); return; }
    const was = `${formatDayShort(b.data.day)} ${formatRange(b.data.start, b.data.end)}`;
    const now = `${formatDayShort(t.day)} ${formatRange(t.start, t.end)}`;
    if (!window.confirm(`Endre ${b.data.title} fra ${was} til ${now}?${b.data.seriesId ? '\n\nBare denne gangen endres. Resten av serien er som før.' : ''}`)) { setDrag(null); return; }
    setDrag((d) => (d ? { ...d, saving: true } : d));
    toast('Lagrer ny tid …');
    try {
      const res = await api.moveBooking({ clubId, bookingId: b.id, start: t.start, end: t.end });
      toast(res.status === 'pending' && b.data.status !== 'pending' ? 'Endringen er sendt til godkjenning' : 'Tiden er endret');
    } catch (e) {
      toast(errorText(e));
    } finally {
      setDrag(null);
    }
  }

  /** Egenskaper for brikken som kan dras. row: raden den hører til (for å finne dagen under musa). */
  function bind(b: WithId<Booking>, row?: string) {
    if (!canDrag(b.data) || drag?.saving) return {};
    return {
      'data-draggable': true,
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (e.buttons || e.pointerType === 'touch') return;
        const m = modeAt(e.currentTarget, e.clientY);
        e.currentTarget.style.cursor = m === 'move' ? 'grab' : 'ns-resize';
      },
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (e.button !== 0 || e.pointerType === 'touch') return;
        const mode = modeAt(e.currentTarget, e.clientY);
        const x0 = e.clientX, y0 = e.clientY;
        let started = false;
        let last: Drag = { id: b.id, mode, deltaMin: 0, day: b.data.day };
        const move = (ev: PointerEvent) => {
          if (!started && Math.abs(ev.clientY - y0) < 4 && Math.abs(ev.clientX - x0) < 4) return;
          started = true;
          ev.preventDefault();
          let day = last.day;
          if (mode === 'move' && row !== undefined) {
            const cell = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-day]');
            if (cell && cell.dataset.row === row && cell.dataset.day) day = cell.dataset.day;
          }
          const deltaMin = Math.round(((ev.clientY - y0) / pxPerHour) * 4) * 15;
          if (deltaMin !== last.deltaMin || day !== last.day) {
            last = { ...last, deltaMin, day };
            setDrag(last);
          }
        };
        const up = () => {
          stop();
          if (!started) return;
          suppressClick.current = true;
          setTimeout(() => { suppressClick.current = false; }, 0);
          void commit(b, draggedTimes(b.data, last.mode, last.deltaMin, last.day));
        };
        const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { stop(); setDrag(null); } };
        const stop = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
          window.removeEventListener('keydown', key);
          document.body.classList.remove('is-dragging');
          cleanup.current = null;
        };
        cleanup.current?.();
        cleanup.current = stop;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        window.addEventListener('keydown', key);
        document.body.classList.add('is-dragging');
      },
    };
  }

  /** Bookingen slik den skal vises nå (flyttet mens den dras eller lagres). */
  function view<T extends WithId<Booking>>(b: T): T {
    if (!drag || drag.id !== b.id) return b;
    return { ...b, data: { ...b.data, ...draggedTimes(b.data, drag.mode, drag.deltaMin, drag.day) } };
  }

  return {
    bind,
    view,
    draggingId: drag?.id ?? null,
    /** Sant rett etter en dra-bevegelse: da skal ikke klikket åpne bookingen. */
    consumeClick: () => suppressClick.current,
  };
}

