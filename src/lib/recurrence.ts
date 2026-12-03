/**
 * Pure recurrence calculation, rolling-window scheduling, and legacy backfill detection utilities.
 */

import { getZonedDateParts, zonedDateTimeToUtc, resolveTimezone } from "@/lib/timezone";

export type RecurrenceFrequencyValue = "WEEKLY" | "BIWEEKLY" | "MONTHLY";

export interface RollingWindowConfig {
  /** Number of days ahead to keep materialized in the database. */
  horizonDays: number;
  /** Refill when the last generated occurrence falls closer than this many days from now. */
  refillThresholdDays: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export function getRollingWindowConfig(frequency: RecurrenceFrequencyValue): RollingWindowConfig {
  if (frequency === "MONTHLY") {
    return {
      horizonDays: 180,
      refillThresholdDays: 120,
    };
  }
  return {
    horizonDays: 90,
    refillThresholdDays: 60,
  };
}

export function formatFrequencyLabel(frequency: RecurrenceFrequencyValue): string {
  switch (frequency) {
    case "WEEKLY":
      return "Weekly";
    case "BIWEEKLY":
      return "Bi-weekly";
    case "MONTHLY":
      return "Monthly";
  }
}

export function getWeekdayName(dayOfWeek: number): string {
  return WEEKDAY_NAMES[((dayOfWeek % 7) + 7) % 7] ?? "Monday";
}

export function parseTimeOfDay(timeOfDay: string): { hours: number; minutes: number } {
  const [hStr, mStr] = (timeOfDay || "09:00").split(":");
  const hours = Math.max(0, Math.min(23, parseInt(hStr || "9", 10) || 0));
  const minutes = Math.max(0, Math.min(59, parseInt(mStr || "0", 10) || 0));
  return { hours, minutes };
}

/**
 * Computes the exact UTC Date for the N-th occurrence (0-indexed) of a recurring schedule,
 * preserving the wall-clock time in the account owner's timezone across DST transitions
 * and clamping month-end days cleanly for MONTHLY schedules.
 */
export function computeOccurrenceDateAtStep(params: {
  startDate: Date;
  frequency: RecurrenceFrequencyValue;
  stepIndex: number;
  timeOfDay: string;
  dayOfMonth?: number;
  timeZone?: string | null;
}): Date {
  const tz = resolveTimezone(params.timeZone);
  const startParts = getZonedDateParts(params.startDate, tz);
  const { hours, minutes } = parseTimeOfDay(params.timeOfDay);

  if (params.frequency === "WEEKLY" || params.frequency === "BIWEEKLY") {
    const stepDays = params.frequency === "WEEKLY" ? 7 : 14;
    const shiftedUtc = new Date(
      Date.UTC(startParts.year, startParts.month - 1, startParts.day + params.stepIndex * stepDays),
    );
    return zonedDateTimeToUtc(
      shiftedUtc.getUTCFullYear(),
      shiftedUtc.getUTCMonth() + 1,
      shiftedUtc.getUTCDate(),
      hours,
      minutes,
      tz,
    );
  }

  // MONTHLY: anchor to target dayOfMonth (clamped to the last day of each target month)
  const anchorDay = params.dayOfMonth ?? startParts.day;
  const totalMonths = startParts.year * 12 + (startParts.month - 1) + params.stepIndex;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1; // 1..12
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetDay = Math.min(anchorDay, daysInTargetMonth);

  return zonedDateTimeToUtc(targetYear, targetMonth, targetDay, hours, minutes, tz);
}

/**
 * Generates an exact fixed count of occurrences starting from `startDate`.
 */
export function generateFixedOccurrences(params: {
  startDate: Date;
  frequency: RecurrenceFrequencyValue;
  count: number;
  timeOfDay?: string;
  dayOfMonth?: number;
  timeZone?: string | null;
}): Date[] {
  const tz = resolveTimezone(params.timeZone);
  const startParts = getZonedDateParts(params.startDate, tz);
  const timeOfDay = params.timeOfDay ?? startParts.timeOfDay;
  const dayOfMonth = params.dayOfMonth ?? startParts.day;
  const safeCount = Math.max(1, Math.min(params.count, 52));

  const dates: Date[] = [];
  for (let i = 0; i < safeCount; i++) {
    dates.push(
      computeOccurrenceDateAtStep({
        startDate: params.startDate,
        frequency: params.frequency,
        stepIndex: i,
        timeOfDay,
        dayOfMonth,
        timeZone: tz,
      }),
    );
  }
  return dates;
}

/**
 * Computes the next batch of occurrence dates needed to fill a recurring schedule
 * up to its rolling horizon (90d for weekly/biweekly, 180d for monthly).
 *
 * - If `lastGeneratedDate` is null/undefined (initial generation), starts from step 0 (`startDate`)
 *   and guarantees at least the initial occurrence even if `startDate` is beyond the horizon.
 * - If `lastGeneratedDate` is already at or beyond `now + refillThresholdDays` (and `force` is false),
 *   returns an empty array (no refill needed yet).
 */
export function generateOccurrencesToHorizon(params: {
  startDate: Date;
  frequency: RecurrenceFrequencyValue;
  timeOfDay: string;
  dayOfMonth?: number;
  timeZone?: string | null;
  lastGeneratedDate?: Date | null;
  now?: Date;
  force?: boolean;
}): Date[] {
  const now = params.now ?? new Date();
  const tz = resolveTimezone(params.timeZone);
  const { horizonDays, refillThresholdDays } = getRollingWindowConfig(params.frequency);

  const thresholdTime = now.getTime() + refillThresholdDays * MS_PER_DAY;
  const baseHorizonAnchor = Math.max(now.getTime(), params.startDate.getTime());
  const targetHorizonTime = baseHorizonAnchor + horizonDays * MS_PER_DAY;

  if (
    !params.force &&
    params.lastGeneratedDate &&
    params.lastGeneratedDate.getTime() >= thresholdTime
  ) {
    return [];
  }

  const startParts = getZonedDateParts(params.startDate, tz);
  const dayOfMonth = params.dayOfMonth ?? startParts.day;

  const isInitial = !params.lastGeneratedDate;
  const minAllowedTime = isInitial
    ? params.startDate.getTime() - 60 * 1000
    : Math.max(params.lastGeneratedDate!.getTime() + 1000, now.getTime() - 5 * 60 * 1000);

  // Fast-forward stepIndex close to minAllowedTime to keep loops O(1) even for multi-year series
  let stepIndex = 0;
  if (!isInitial && minAllowedTime > params.startDate.getTime()) {
    const approxDaysAhead = (minAllowedTime - params.startDate.getTime()) / MS_PER_DAY;
    if (params.frequency === "WEEKLY") {
      stepIndex = Math.max(0, Math.floor(approxDaysAhead / 7) - 2);
    } else if (params.frequency === "BIWEEKLY") {
      stepIndex = Math.max(0, Math.floor(approxDaysAhead / 14) - 2);
    } else {
      stepIndex = Math.max(0, Math.floor(approxDaysAhead / 31) - 2);
    }
  }

  const dates: Date[] = [];
  const MAX_ITERATIONS = 500;

  for (let iter = 0; iter < MAX_ITERATIONS; iter++, stepIndex++) {
    const occDate = computeOccurrenceDateAtStep({
      startDate: params.startDate,
      frequency: params.frequency,
      stepIndex,
      timeOfDay: params.timeOfDay,
      dayOfMonth,
      timeZone: tz,
    });

    if (occDate.getTime() > targetHorizonTime) {
      if (isInitial && dates.length === 0) {
        dates.push(occDate);
      }
      break;
    }

    if (occDate.getTime() >= minAllowedTime) {
      dates.push(occDate);
    }
  }

  return dates;
}

export interface LegacyAppointmentCandidate {
  id: string;
  date: Date;
  price: number;
  durationMinutes: number | null;
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED";
  createdAt: Date;
}

export interface DetectedLegacySeries {
  frequency: RecurrenceFrequencyValue;
  startDate: Date;
  lastGeneratedDate: Date;
  timeOfDay: string;
  dayOfWeek: number;
  dayOfMonth: number;
  price: number;
  durationMinutes: number | null;
  appointmentIds: string[];
}

function classifyDayGap(diffDays: number): RecurrenceFrequencyValue | null {
  if (diffDays >= 6 && diffDays <= 8) return "WEEKLY";
  if (diffDays >= 13 && diffDays <= 15) return "BIWEEKLY";
  if (diffDays >= 27 && diffDays <= 32) return "MONTHLY";
  return null;
}

function detectBatchFrequency(sorted: LegacyAppointmentCandidate[]): RecurrenceFrequencyValue | null {
  if (sorted.length < 2) return null;

  const counts: Record<RecurrenceFrequencyValue, number> = {
    WEEKLY: 0,
    BIWEEKLY: 0,
    MONTHLY: 0,
  };

  for (let i = 1; i < sorted.length; i++) {
    const diffDays = Math.round(
      (sorted[i].date.getTime() - sorted[i - 1].date.getTime()) / MS_PER_DAY,
    );
    const freq = classifyDayGap(diffDays);
    if (freq) {
      counts[freq]++;
    }
  }

  const totalGaps = sorted.length - 1;
  const bestEntry = (Object.entries(counts) as Array<[RecurrenceFrequencyValue, number]>).sort(
    (a, b) => b[1] - a[1],
  )[0];

  // Require majority of consecutive gaps in the batch to match a known cadence
  if (bestEntry && bestEntry[1] > 0 && bestEntry[1] >= Math.ceil(totalGaps / 2)) {
    return bestEntry[0];
  }

  return null;
}

function buildSeriesMetadata(
  sorted: LegacyAppointmentCandidate[],
  frequency: RecurrenceFrequencyValue,
  timeZone: string,
): DetectedLegacySeries {
  const scheduledInGroup = sorted.filter((a) => a.status === "SCHEDULED");
  const anchor = scheduledInGroup[scheduledInGroup.length - 1] ?? sorted[sorted.length - 1];
  const anchorParts = getZonedDateParts(anchor.date, timeZone);

  return {
    frequency,
    startDate: sorted[0].date,
    lastGeneratedDate: sorted[sorted.length - 1].date,
    timeOfDay: anchorParts.timeOfDay,
    dayOfWeek: anchorParts.dayOfWeek,
    dayOfMonth: anchorParts.day,
    price: anchor.price,
    durationMinutes: anchor.durationMinutes,
    appointmentIds: sorted.map((a) => a.id),
  };
}

/**
 * Analyzes legacy (unlinked) appointments for a single client and identifies active recurring series.
 * Only detects series that still have at least one SCHEDULED appointment so inactive/former clients
 * are never resurrected automatically.
 */
export function detectLegacyRecurringGroups(
  appointments: LegacyAppointmentCandidate[],
  timeZoneInput?: string | null,
): DetectedLegacySeries[] {
  const tz = resolveTimezone(timeZoneInput);
  const nonCancelled = appointments
    .filter((a) => a.status === "SCHEDULED" || a.status === "COMPLETED")
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  if (!nonCancelled.some((a) => a.status === "SCHEDULED")) {
    return [];
  }

  const detected: DetectedLegacySeries[] = [];
  const claimedIds = new Set<string>();

  // Pass 1: Group appointments created together in a single recurring createMany batch (within 10s)
  const byCreatedAt = [...nonCancelled].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const batches: LegacyAppointmentCandidate[][] = [];

  for (const apt of byCreatedAt) {
    const lastBatch = batches[batches.length - 1];
    if (
      lastBatch &&
      Math.abs(apt.createdAt.getTime() - lastBatch[lastBatch.length - 1].createdAt.getTime()) <=
        10_000
    ) {
      lastBatch.push(apt);
    } else {
      batches.push([apt]);
    }
  }

  for (const batch of batches) {
    if (batch.length < 2) continue;
    if (!batch.some((a) => a.status === "SCHEDULED")) continue;

    const sortedBatch = [...batch].sort((a, b) => a.date.getTime() - b.date.getTime());
    const freq = detectBatchFrequency(sortedBatch);
    if (!freq) continue;

    detected.push(buildSeriesMetadata(sortedBatch, freq, tz));
    for (const apt of sortedBatch) {
      claimedIds.add(apt.id);
    }
  }

  // Pass 2: Catch clients with remaining unclaimed SCHEDULED appointments whose cadence spans
  // across separate creations or recent COMPLETED + final SCHEDULED visit.
  const unclaimed = nonCancelled.filter((a) => !claimedIds.has(a.id));
  const unclaimedScheduled = unclaimed.filter((a) => a.status === "SCHEDULED");

  for (const seed of [...unclaimedScheduled].reverse()) {
    if (claimedIds.has(seed.id)) continue;

    const seedParts = getZonedDateParts(seed.date, tz);
    const seedMinutes = seedParts.hours * 60 + seedParts.minutes;

    // Look backwards for a regular cadence chain ending at `seed`
    for (const candidateFreq of ["WEEKLY", "BIWEEKLY", "MONTHLY"] as const) {
      const chain: LegacyAppointmentCandidate[] = [seed];
      let current = seed;

      for (let i = unclaimed.length - 1; i >= 0; i--) {
        const prev = unclaimed[i];
        if (claimedIds.has(prev.id) || prev.id === current.id) continue;
        if (prev.date.getTime() >= current.date.getTime()) continue;

        const diffDays = Math.round(
          (current.date.getTime() - prev.date.getTime()) / MS_PER_DAY,
        );
        if (classifyDayGap(diffDays) !== candidateFreq) continue;

        const prevParts = getZonedDateParts(prev.date, tz);
        const prevMinutes = prevParts.hours * 60 + prevParts.minutes;
        if (Math.abs(prevMinutes - seedMinutes) > 120) continue;

        if (
          (candidateFreq === "WEEKLY" || candidateFreq === "BIWEEKLY") &&
          prevParts.dayOfWeek !== seedParts.dayOfWeek
        ) {
          continue;
        }

        chain.unshift(prev);
        current = prev;
      }

      if (chain.length >= 2) {
        detected.push(buildSeriesMetadata(chain, candidateFreq, tz));
        for (const apt of chain) {
          claimedIds.add(apt.id);
        }
        break;
      }
    }
  }

  return detected;
}
