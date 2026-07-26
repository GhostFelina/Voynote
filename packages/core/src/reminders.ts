/**
 * Reminder scheduling.
 *
 * The interesting mode is `nag`: attach a time to a note and Voynote keeps
 * asking "did you actually do this?" until you acknowledge it. The whole design
 * problem is being persistent without becoming spam, so three guards are built
 * in and none of them are optional:
 *
 *  - quiet hours, so it never wakes anyone up;
 *  - a hard fire cap (`NAG_MAX_FIRES`), after which it goes silent;
 *  - escalation that *shortens* intervals only up to a floor, never below it.
 *
 * All computation is pure and timezone-aware via `Intl`, so the same function
 * decides the next fire on the server (cron) and on the device (local
 * notification scheduling) and they agree.
 */
import { NAG_ESCALATION_MIN, NAG_MAX_FIRES } from './constants';
import type { Reminder, ReminderState } from './types';

const MINUTE = 60_000;

/* ------------------------------------------------------------------ */
/* Timezone helpers                                                    */
/* ------------------------------------------------------------------ */

/**
 * Wall-clock minutes-since-midnight for `date` in `timezone`.
 *
 * `Intl.DateTimeFormat` is the only dependency-free way to do this correctly
 * across DST transitions; hand-rolled offset math gets it wrong twice a year.
 */
export function localMinutes(date: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return hour * 60 + minute;
  } catch {
    // Unknown timezone: fall back to UTC rather than throwing mid-schedule.
    return date.getUTCHours() * 60 + date.getUTCMinutes();
  }
}

function parseHHMM(value: string | undefined): number | null {
  if (!value) return null;
  const [h, m] = value.split(':');
  const hour = Number(h);
  const minute = Number(m);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  return hour * 60 + minute;
}

/**
 * Is `date` inside the user's quiet hours?
 *
 * Handles the overnight case (`22:00`–`08:00`) where the range wraps midnight.
 */
export function isQuietHours(date: Date, reminder: Reminder): boolean {
  const from = parseHHMM(reminder.quietFrom);
  const to = parseHHMM(reminder.quietTo);
  if (from === null || to === null || from === to) return false;

  const now = localMinutes(date, reminder.timezone);
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/** Push a timestamp forward to the first moment quiet hours end. */
function skipQuietHours(date: Date, reminder: Reminder): Date {
  if (!isQuietHours(date, reminder)) return date;
  const to = parseHHMM(reminder.quietTo);
  if (to === null) return date;

  // Step in 15-minute increments until we are out. Bounded by 24h, so this can
  // never spin: the quiet window is at most a day long by construction.
  let cursor = new Date(date.getTime());
  for (let i = 0; i < 96; i++) {
    cursor = new Date(cursor.getTime() + 15 * MINUTE);
    if (!isQuietHours(cursor, reminder)) return cursor;
  }
  return cursor;
}

/* ------------------------------------------------------------------ */
/* Scheduling                                                          */
/* ------------------------------------------------------------------ */

/**
 * Interval to use for the next nag, in minutes.
 *
 * With `escalate` on, each unacknowledged fire steps down `NAG_ESCALATION_MIN`
 * and then holds at the floor — it gets more insistent, then stops getting
 * worse. Without escalation the configured interval is used unchanged.
 */
export function nextNagInterval(reminder: Reminder, state: ReminderState): number {
  const base = reminder.intervalMinutes ?? 60;
  if (!reminder.escalate) return base;

  const step = Math.min(state.fireCount, NAG_ESCALATION_MIN.length - 1);
  const escalated = NAG_ESCALATION_MIN[step] ?? base;
  // Escalation may only shorten, never lengthen, the user's chosen interval.
  return Math.min(base, escalated);
}

/**
 * Compute when a reminder should next fire, or `null` if it is finished.
 *
 * Returns `null` when the note is completed, when the user acknowledged a
 * one-shot, or when a nag has exhausted its fire budget.
 */
export function computeNextFire(
  reminder: Reminder,
  state: ReminderState,
  now: Date = new Date(),
): Date | null {
  if (state.completedAt) return null;

  if (state.snoozedUntil) {
    const snoozed = new Date(state.snoozedUntil);
    if (snoozed > now) return snoozed;
  }

  const due = new Date(reminder.dueAt);

  switch (reminder.mode) {
    case 'once': {
      if (state.acknowledgedAt || state.fireCount > 0) return null;
      return skipQuietHours(due > now ? due : now, reminder);
    }

    case 'nag': {
      if (state.acknowledgedAt) return null;
      if (state.fireCount >= NAG_MAX_FIRES) return null;
      if (state.fireCount === 0) return skipQuietHours(due > now ? due : now, reminder);

      const last = state.lastFiredAt ? new Date(state.lastFiredAt) : due;
      const interval = nextNagInterval(reminder, state);
      let next = new Date(last.getTime() + interval * MINUTE);
      // If we were offline through several intervals, don't fire a burst of
      // backlogged notifications — just schedule the next one from now.
      if (next < now) next = new Date(now.getTime() + interval * MINUTE);
      return skipQuietHours(next, reminder);
    }

    case 'recurring': {
      const interval = reminder.intervalMinutes ?? 24 * 60;
      if (state.fireCount === 0 && due > now) return skipQuietHours(due, reminder);

      const last = state.lastFiredAt ? new Date(state.lastFiredAt) : due;
      let next = new Date(last.getTime() + interval * MINUTE);
      while (next <= now) next = new Date(next.getTime() + interval * MINUTE);
      return skipQuietHours(next, reminder);
    }

    default:
      return null;
  }
}

/** Fold a fire event into the state. Pure — callers persist the result. */
export function recordFire(state: ReminderState, firedAt: Date = new Date()): ReminderState {
  return {
    ...state,
    fireCount: state.fireCount + 1,
    lastFiredAt: firedAt.toISOString(),
    snoozedUntil: null,
  };
}

export function acknowledge(state: ReminderState, at: Date = new Date()): ReminderState {
  return { ...state, acknowledgedAt: at.toISOString(), nextFireAt: null, snoozedUntil: null };
}

export function complete(state: ReminderState, at: Date = new Date()): ReminderState {
  return {
    ...state,
    completedAt: at.toISOString(),
    acknowledgedAt: state.acknowledgedAt ?? at.toISOString(),
    nextFireAt: null,
    snoozedUntil: null,
  };
}

export function snooze(state: ReminderState, minutes: number, now: Date = new Date()): ReminderState {
  return { ...state, snoozedUntil: new Date(now.getTime() + minutes * MINUTE).toISOString() };
}

export function emptyReminderState(): ReminderState {
  return {
    fireCount: 0,
    lastFiredAt: null,
    nextFireAt: null,
    acknowledgedAt: null,
    completedAt: null,
    snoozedUntil: null,
  };
}

/** Overdue = due in the past, not completed, not acknowledged. */
export function isOverdue(reminder: Reminder, state: ReminderState, now: Date = new Date()): boolean {
  if (state.completedAt || state.acknowledgedAt) return false;
  return new Date(reminder.dueAt) < now;
}
