// Kall til Cloud Functions. Typene speiler functions/src/*.ts.
import { callable } from './firebase';
import type { BookingKind, SyncStatus } from '@shared/model';

export interface OccurrenceResult {
  day: string;
  bookingId?: string;
  error?: string;
}

export const api = {
  createBooking: callable<
    {
      clubId: string;
      fieldId: string;
      parts: number[];
      start: number;
      end: number;
      teamId: string | null;
      title?: string;
      kind?: BookingKind;
      note?: string;
      repeatWeeks?: number;
    },
    { status: 'confirmed' | 'pending'; results: OccurrenceResult[] }
  >('createBooking'),
  cancelBooking: callable<{ clubId: string; bookingId: string; series?: boolean }, { released: number }>('cancelBooking'),
  reviewBooking: callable<{ clubId: string; bookingId: string; approve: boolean; reason?: string; series?: boolean }, { count: number }>('reviewBooking'),
  updateBookingInfo: callable<{ clubId: string; bookingId: string; lockerRooms?: string[]; note?: string }, { ok: boolean }>('updateBookingInfo'),
  acceptInvites: callable<Record<string, never>, { clubs: string[] }>('acceptInvites'),
  dugnadSignup: callable<{ clubId: string; dugnadId: string; teamId: string; role: string; name: string; phone?: string }, { signupId: string; token: string }>('dugnadSignup'),
  dugnadCancel: callable<{ clubId: string; signupId: string; token?: string }, { ok: boolean }>('dugnadCancel'),
  syncMatchesNow: callable<{ clubId: string }, SyncStatus>('syncMatchesNow', 300_000),
};
