// Text alerts consent (Dec 12 2026): a number counts as joined when its LATEST join (request or Klaviyo confirmation)
// comes after its latest opt-out. Using the confirmation first missed members who confirmed, opted out, then joined
// again: the old confirmation predates the opt-out, so the new request was ignored and the Daily Giveaway online entry
// (and the Welcome Pack sign-up step) stayed locked while their window showed Text Alerts as joined.
type SmsConsent = { smsPhone: string | null; smsRequestedAt: Date | null; smsConfirmedAt: Date | null; smsOptOutAt: Date | null };

export function smsJoined(m: SmsConsent | null | undefined) {
  if (!m?.smsPhone) return false;
  const times = [m.smsConfirmedAt, m.smsRequestedAt].filter((d): d is Date => !!d).map((d) => d.getTime());
  if (!times.length) return false;
  return !m.smsOptOutAt || m.smsOptOutAt.getTime() < Math.max(...times);
}
