// Kall til Cloud Functions. Typene speiler functions/src/*.ts.
import { callable } from './firebase';
import type { BookingKind, PlanSlot, SyncStatus } from '@shared/model';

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
  moveBooking: callable<{ clubId: string; bookingId: string; fieldId?: string; parts?: number[]; start: number; end: number }, { status: string }>('moveBooking'),
  cancelBooking: callable<{ clubId: string; bookingId: string; series?: boolean }, { released: number }>('cancelBooking'),
  reviewBooking: callable<{ clubId: string; bookingId: string; approve: boolean; reason?: string; series?: boolean }, { count: number }>('reviewBooking'),
  updateBookingInfo: callable<{ clubId: string; bookingId: string; lockerRooms?: string[]; note?: string }, { ok: boolean }>('updateBookingInfo'),
  acceptInvites: callable<Record<string, never>, { clubs: string[] }>('acceptInvites'),
  dugnadSignup: callable<{ clubId: string; dugnadId: string; teamId: string; role: string; name: string; attended?: boolean }, { signupId: string; token: string }>('dugnadSignup'),
  dugnadCancel: callable<{ clubId: string; signupId: string; token?: string }, { ok: boolean }>('dugnadCancel'),
  rentalRequest: callable<{ clubId: string; fieldId: string; start: number; end: number; name: string; email: string; phone?: string; organization?: string; purpose: string; acceptTerms: boolean; optionId?: string; member?: boolean }, { id: string }>('rentalRequest'),
  reviewRental: callable<{ clubId: string; requestId: string; approve: boolean; reply?: string }, { bookingIds: string[]; emailed: boolean }>('reviewRental'),
  notifyTrainingRound: callable<{ clubId: string; roundId: string; onlyMissing?: boolean }, { recipients: number; teams: number; withoutLeader: string[] }>('notifyTrainingRound'),
  suggestTrainingPlanAI: callable<{ clubId: string; roundId: string }, { plan: Record<string, PlanSlot[]>; note: string }>('suggestTrainingPlanAI', 300_000),
  syncMatchesNow: callable<{ clubId: string }, SyncStatus>('syncMatchesNow', 300_000),
};
