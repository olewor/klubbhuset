// Inngang for alle Cloud Functions i Lagtid.
import { setGlobalOptions } from 'firebase-functions/v2';
import { REGION } from './core';

setGlobalOptions({ region: REGION, maxInstances: 10 });

export { createBooking, cancelBooking, reviewBooking, updateBookingInfo, moveBooking, moveSeries } from './bookings';
export { syncMatchesNightly, syncMatchesNow } from './matches';
export { acceptInvites, onMemberWrite, syncStaff, onClosureCreated, ical, remindTomorrow } from './misc';
export { dugnadSignup, dugnadCancel, onDugnadDeleted, cleanupDugnadSignups } from './dugnads';
export { rentalRequest, reviewRental } from './rental';
export { notifyTrainingRound, suggestTrainingPlanAI } from './planning';
export { contact } from './contact';
export { platformCreateClub, platformJoinClub, platformOverview, platformReply, cleanupPlatform } from './platform';
export { askHelp, createSupportTicket, submitSuggestion } from './help';
export { clubSuggestion } from './clubSuggestions';
export { registerClub, cancelSubscription, updateBillingContact, platformUpdateBilling, subscriptionDaily } from './subscription';
export { placeOrder } from './shop';
export { setClubAiKey } from './aiKey';
export { aiImport, aiUsageSummary } from './aiTools';
export { remindKeys } from './keys';
export { trialRequest } from './trial';
export { rideAdd, rideCancel } from './rides';
export { sendInvite } from './invites';
export { auditFields, auditTeams, auditDugnads, auditKeys, auditMembers, auditInvites, auditClosures, auditPlayers } from './audit';
export { deleteUnused } from './deleteUnused';
