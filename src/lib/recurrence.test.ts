import { describe, it, expect } from "vitest";
import {
  computeOccurrenceDateAtStep,
  generateFixedOccurrences,
  generateOccurrencesToHorizon,
  detectLegacyRecurringGroups,
  getRollingWindowConfig,
  type LegacyAppointmentCandidate,
} from "./recurrence";
import { getZonedDateParts } from "./timezone";

describe("recurrence utilities", () => {
  it("returns 90d horizon / 60d threshold for weekly & biweekly and 180d / 120d for monthly", () => {
    expect(getRollingWindowConfig("WEEKLY")).toEqual({ horizonDays: 90, refillThresholdDays: 60 });
    expect(getRollingWindowConfig("BIWEEKLY")).toEqual({ horizonDays: 90, refillThresholdDays: 60 });
    expect(getRollingWindowConfig("MONTHLY")).toEqual({ horizonDays: 180, refillThresholdDays: 120 });
  });

  it("preserves local wall-clock time across DST transitions in Australia/Sydney", () => {
    // Sydney DST starts first Sunday in October (Oct 4, 2026)
    const start = new Date("2026-09-28T23:00:00.000Z"); // Sep 29, 2026 09:00 AEST (UTC+10)
    const nextWeek = computeOccurrenceDateAtStep({
      startDate: start,
      frequency: "WEEKLY",
      stepIndex: 1,
      timeOfDay: "09:00",
      timeZone: "Australia/Sydney",
    });

    const parts = getZonedDateParts(nextWeek, "Australia/Sydney");
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(10);
    expect(parts.day).toBe(6);
    expect(parts.timeOfDay).toBe("09:00");
  });

  it("anchors monthly recurrence to dayOfMonth without permanently drifting after short months", () => {
    const start = new Date("2026-01-31T01:00:00.000Z"); // Jan 31, 2026 09:00 Perth (UTC+8)
    const dates = generateFixedOccurrences({
      startDate: start,
      frequency: "MONTHLY",
      count: 3,
      timeOfDay: "09:00",
      dayOfMonth: 31,
      timeZone: "Australia/Perth",
    });

    const p0 = getZonedDateParts(dates[0], "Australia/Perth");
    const p1 = getZonedDateParts(dates[1], "Australia/Perth");
    const p2 = getZonedDateParts(dates[2], "Australia/Perth");

    expect([p0.month, p0.day, p0.timeOfDay]).toEqual([1, 31, "09:00"]);
    expect([p1.month, p1.day, p1.timeOfDay]).toEqual([2, 28, "09:00"]);
    expect([p2.month, p2.day, p2.timeOfDay]).toEqual([3, 31, "09:00"]);
  });

  it("generates initial ongoing weekly occurrences for a 90-day horizon", () => {
    const now = new Date("2026-06-01T00:00:00.000Z");
    const start = new Date("2026-06-02T01:00:00.000Z"); // Jun 2 09:00 Perth

    const dates = generateOccurrencesToHorizon({
      startDate: start,
      frequency: "WEEKLY",
      timeOfDay: "09:00",
      timeZone: "Australia/Perth",
      lastGeneratedDate: null,
      now,
    });

    // ~90 days / 7 days = 13 occurrences (steps 0..12)
    expect(dates.length).toBeGreaterThanOrEqual(12);
    expect(dates.length).toBeLessThanOrEqual(14);
    expect(dates[0].getTime()).toBe(start.getTime());
  });

  it("does not refill when lastGeneratedDate is still beyond refill threshold, and refills once inside threshold", () => {
    const start = new Date("2026-06-02T01:00:00.000Z");
    const initialDates = generateOccurrencesToHorizon({
      startDate: start,
      frequency: "WEEKLY",
      timeOfDay: "09:00",
      timeZone: "Australia/Perth",
      lastGeneratedDate: null,
      now: new Date("2026-06-01T00:00:00.000Z"),
    });
    const lastGenerated = initialDates[initialDates.length - 1];

    // 10 days later: still > 60 days ahead -> no refill needed
    const noRefill = generateOccurrencesToHorizon({
      startDate: start,
      frequency: "WEEKLY",
      timeOfDay: "09:00",
      timeZone: "Australia/Perth",
      lastGeneratedDate: lastGenerated,
      now: new Date("2026-06-11T00:00:00.000Z"),
    });
    expect(noRefill).toEqual([]);

    // 40 days later: < 60 days ahead -> refills up to +90 days from now
    const refilled = generateOccurrencesToHorizon({
      startDate: start,
      frequency: "WEEKLY",
      timeOfDay: "09:00",
      timeZone: "Australia/Perth",
      lastGeneratedDate: lastGenerated,
      now: new Date("2026-07-11T00:00:00.000Z"),
    });
    expect(refilled.length).toBeGreaterThanOrEqual(4);
    expect(refilled[0].getTime()).toBeGreaterThan(lastGenerated.getTime());
  });

  describe("detectLegacyRecurringGroups", () => {
    it("detects a weekly batch created via createMany", () => {
      const createdAt = new Date("2026-05-01T02:00:00.000Z");
      const candidates: LegacyAppointmentCandidate[] = [
        {
          id: "a1",
          date: new Date("2026-06-01T01:00:00.000Z"),
          price: 120,
          durationMinutes: 120,
          status: "COMPLETED",
          createdAt,
        },
        {
          id: "a2",
          date: new Date("2026-06-08T01:00:00.000Z"),
          price: 120,
          durationMinutes: 120,
          status: "SCHEDULED",
          createdAt,
        },
        {
          id: "a3",
          date: new Date("2026-06-15T01:00:00.000Z"),
          price: 120,
          durationMinutes: 120,
          status: "SCHEDULED",
          createdAt,
        },
      ];

      const groups = detectLegacyRecurringGroups(candidates, "Australia/Perth");
      expect(groups).toHaveLength(1);
      expect(groups[0].frequency).toBe("WEEKLY");
      expect(groups[0].appointmentIds).toEqual(["a1", "a2", "a3"]);
      expect(groups[0].timeOfDay).toBe("09:00");
    });

    it("rescues a recurring client on their final remaining SCHEDULED visit using recent COMPLETED history", () => {
      const candidates: LegacyAppointmentCandidate[] = [
        {
          id: "c1",
          date: new Date("2026-05-04T01:00:00.000Z"),
          price: 150,
          durationMinutes: 180,
          status: "COMPLETED",
          createdAt: new Date("2026-04-01T00:00:00.000Z"),
        },
        {
          id: "c2",
          date: new Date("2026-05-18T01:00:00.000Z"),
          price: 150,
          durationMinutes: 180,
          status: "COMPLETED",
          createdAt: new Date("2026-04-15T00:00:00.000Z"),
        },
        {
          id: "c3",
          date: new Date("2026-06-01T01:00:00.000Z"),
          price: 160,
          durationMinutes: 180,
          status: "SCHEDULED",
          createdAt: new Date("2026-05-01T00:00:00.000Z"),
        },
      ];

      const groups = detectLegacyRecurringGroups(candidates, "Australia/Perth");
      expect(groups).toHaveLength(1);
      expect(groups[0].frequency).toBe("BIWEEKLY");
      expect(groups[0].price).toBe(160);
      expect(groups[0].appointmentIds).toEqual(["c1", "c2", "c3"]);
    });

    it("ignores clients with no remaining SCHEDULED appointments", () => {
      const createdAt = new Date("2026-01-01T00:00:00.000Z");
      const candidates: LegacyAppointmentCandidate[] = [
        {
          id: "old1",
          date: new Date("2026-02-01T01:00:00.000Z"),
          price: 120,
          durationMinutes: 120,
          status: "COMPLETED",
          createdAt,
        },
        {
          id: "old2",
          date: new Date("2026-02-08T01:00:00.000Z"),
          price: 120,
          durationMinutes: 120,
          status: "COMPLETED",
          createdAt,
        },
      ];

      expect(detectLegacyRecurringGroups(candidates, "Australia/Perth")).toEqual([]);
    });
  });
});
