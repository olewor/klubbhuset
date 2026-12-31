// Kall til Cloud Functions. Typene speiler functions/src/*.ts.
import { callable } from './firebase';
import type { BookingKind, PlanSlot, SyncStatus } from '@shared/model';
import type { HelpMessage } from '@shared/platform';
import type { Billing } from '@shared/subscription';

/** Sakstypene på driftssiden. */
export type CaseKind = 'support' | 'contact' | 'suggestion';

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
  moveSeries: callable<
    { clubId: string; bookingId: string; fieldId?: string; parts?: number[]; day: string; from: string; to: string; skipBusy?: boolean },
    { moved: number; total: number; clashes: { day: string; error: string }[]; status: string | null; results?: { day: string; bookingId?: string; error?: string }[] }
  >('moveSeries', 120_000),
  moveBooking: callable<{ clubId: string; bookingId: string; fieldId?: string; parts?: number[]; start: number; end: number }, { status: string }>('moveBooking'),
  cancelBooking: callable<{ clubId: string; bookingId: string; series?: boolean }, { released: number }>('cancelBooking'),
  reviewBooking: callable<{ clubId: string; bookingId: string; approve: boolean; reason?: string; series?: boolean }, { count: number }>('reviewBooking'),
  updateBookingInfo: callable<{ clubId: string; bookingId: string; lockerRooms?: string[]; note?: string }, { ok: boolean }>('updateBookingInfo'),
  acceptInvites: callable<Record<string, never>, { clubs: string[]; platformAdmin?: boolean }>('acceptInvites'),
  dugnadSignup: callable<{ clubId: string; dugnadId: string; teamId: string; role: string; name: string; attended?: boolean }, { signupId: string; token: string }>('dugnadSignup'),
  dugnadCancel: callable<{ clubId: string; signupId: string; token?: string }, { ok: boolean }>('dugnadCancel'),
  rentalRequest: callable<{ clubId: string; fieldId: string; start: number; end: number; name: string; email: string; phone?: string; organization?: string; purpose: string; acceptTerms: boolean; optionId?: string; member?: boolean }, { id: string }>('rentalRequest'),
  reviewRental: callable<{ clubId: string; requestId: string; approve: boolean; reply?: string }, { bookingIds: string[]; emailed: boolean }>('reviewRental'),
  notifyTrainingRound: callable<{ clubId: string; roundId: string; onlyMissing?: boolean }, { recipients: number; teams: number; withoutLeader: string[] }>('notifyTrainingRound'),
  suggestTrainingPlanAI: callable<{ clubId: string; roundId: string }, { plan: Record<string, PlanSlot[]>; note: string }>('suggestTrainingPlanAI', 300_000),
  syncMatchesNow: callable<{ clubId: string }, SyncStatus>('syncMatchesNow', 300_000),
  askHelp: callable<{ question: string; chatId?: string | null; clubId?: string | null }, { chatId: string; answer: string }>('askHelp', 90_000),
  createSupportTicket: callable<{ message: string; email?: string; name?: string; clubId?: string | null; chat?: HelpMessage[] }, { id: string }>('createSupportTicket'),
  clubSuggestion: callable<{ clubId: string; message: string; name?: string; email?: string; anonymous: boolean; website?: string }, { ok: boolean }>('clubSuggestion'),
  submitSuggestion: callable<{ message: string; area: string; reply: boolean; email?: string; name?: string; clubId?: string | null; website?: string }, { id: string | null }>('submitSuggestion'),
  platformOverview: callable<Record<string, never>, { clubs: ClubOverview[] }>('platformOverview', 120_000),
  sendInvite: callable<{ clubId: string; email: string }, { emailed: boolean }>('sendInvite'),
  platformJoinClub: callable<{ clubId: string }, { ok: boolean; already: boolean }>('platformJoinClub'),
  platformCreateClub: callable<{ id: string; name: string; shortName?: string; primaryColor?: string; adminEmail: string; adminName?: string; trialEnds?: string; orgNumber?: string }, { id: string; emailed: boolean }>('platformCreateClub'),
  rideAdd: callable<Record<string, unknown>, { rideId: string; token: string }>('rideAdd'),
  rideCancel: callable<{ clubId: string; rideId: string; token?: string }, { ok: boolean }>('rideCancel'),
  trialRequest: callable<Record<string, unknown>, { ok: boolean; teams: string[] }>('trialRequest'),
  remindKeys: callable<{ clubId: string; onlyOverdue?: boolean }, { notified: number; withoutUser: number }>('remindKeys'),
  syncStaff: callable<{ clubId: string }, { count: number }>('syncStaff'),
  deleteUnused: callable<{ clubId: string; kind: 'field' | 'team'; id: string }, { ok: boolean }>('deleteUnused'),
  placeOrder: callable<
    { clubId: string; dugnadId: string; sellerId: string | null; qty: Record<string, number>; buyerName: string; buyerPhone: string; buyerEmail: string; comment: string },
    { id: string; total: number; lines: { productId: string; name: string; price: number; qty: number }[]; sellerName: string; payment: string; delivery: string }
  >('placeOrder'),
  registerClub: callable<{ name: string; shortName?: string; id: string; orgNumber: string; contactName: string; acceptTerms: boolean }, { id: string; trialEnds: string }>('registerClub'),
  cancelSubscription: callable<{ clubId: string; undo?: boolean }, { status: string; accessUntil: string | null }>('cancelSubscription'),
  updateBillingContact: callable<{ clubId: string; contactName: string; contactEmail: string; orgNumber: string }, { ok: boolean }>('updateBillingContact'),
  platformUpdateBilling: callable<{ clubId: string } & Partial<Pick<Billing, 'status' | 'plan' | 'trialEnds' | 'billingFrom' | 'accessUntil' | 'contactName' | 'contactEmail' | 'orgNumber' | 'note' | 'platformAi'>>, { ok: boolean }>('platformUpdateBilling'),
  aiImport: callable<{ clubId: string; kind: 'teams' | 'fields'; text: string }, { rows: ({ name: string; group: string; external?: boolean; org?: string; parts?: 1 | 2 | 4; exists: boolean })[]; note: string; removed: number }>('aiImport'),
  aiUsageSummary: callable<{ clubId: string; data: unknown }, { summary: string; points: string[] }>('aiUsageSummary'),
  setClubAiKey: callable<{ clubId: string; provider?: string; key: string | null; model?: string | null }, { hint: string | null }>('setClubAiKey'),
  platformReply: callable<{ kind: CaseKind; id: string; text: string }, { ok: boolean }>('platformReply'),
};

export interface ClubOverview {
  id: string;
  name: string;
  createdAt: number | null;
  teams: number;
  members: number;
  invites: number;
  bookings30: number;
  lastActivity: number | null;
  billing: Billing | null;
}
