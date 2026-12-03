import { AppointmentStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveTimezone } from "@/lib/timezone";
import {
  generateOccurrencesToHorizon,
  detectLegacyRecurringGroups,
  type RecurrenceFrequencyValue,
} from "@/lib/recurrence";

export interface ExtendSeriesResult {
  seriesId: string;
  createdCount: number;
  newLastGeneratedDate: Date | null;
}

/**
 * Extends a single ACTIVE auto-renewing RecurringSchedule up to its rolling horizon
 * (90 days for weekly/biweekly, 180 days for monthly).
 * Safe to invoke concurrently thanks to @@unique([seriesId, scheduledAnchorDate]) + skipDuplicates.
 */
export async function extendRecurringSchedule(
  seriesId: string,
  options?: { now?: Date; force?: boolean },
): Promise<ExtendSeriesResult> {
  const series = await prisma.recurringSchedule.findUnique({
    where: { id: seriesId },
    include: {
      client: {
        include: {
          user: {
            select: {
              timezone: true,
            },
          },
        },
      },
    },
  });

  if (!series || series.status !== "ACTIVE" || !series.autoRenew) {
    return { seriesId, createdCount: 0, newLastGeneratedDate: series?.lastGeneratedDate ?? null };
  }

  const timeZone = resolveTimezone(series.client.user?.timezone);
  const now = options?.now ?? new Date();

  const newDates = generateOccurrencesToHorizon({
    startDate: series.startDate,
    frequency: series.frequency as RecurrenceFrequencyValue,
    timeOfDay: series.timeOfDay,
    dayOfMonth: series.dayOfMonth,
    timeZone,
    lastGeneratedDate: series.lastGeneratedDate,
    now,
    force: options?.force,
  });

  if (newDates.length === 0) {
    return { seriesId, createdCount: 0, newLastGeneratedDate: series.lastGeneratedDate };
  }

  const clientHourlyRate = series.client.hourlyRate ? Number(series.client.hourlyRate) : 50;
  const fallbackDuration =
    clientHourlyRate > 0 ? Math.round((Number(series.price) / clientHourlyRate) * 60) : null;
  const durationMinutes = series.durationMinutes ?? fallbackDuration;

  const data: Prisma.AppointmentCreateManyInput[] = newDates.map((date) => ({
    clientId: series.clientId,
    seriesId: series.id,
    scheduledAnchorDate: date,
    date,
    price: series.price,
    durationMinutes,
    status: AppointmentStatus.SCHEDULED,
  }));

  const created = await prisma.appointment.createMany({
    data,
    skipDuplicates: true,
  });

  const latestGenerated = newDates[newDates.length - 1];
  await prisma.recurringSchedule.update({
    where: { id: series.id },
    data: {
      lastGeneratedDate: latestGenerated,
    },
  });

  return {
    seriesId: series.id,
    createdCount: created.count,
    newLastGeneratedDate: latestGenerated,
  };
}

export interface ExtendAllResult {
  seriesChecked: number;
  seriesExtended: number;
  appointmentsCreated: number;
  errors: string[];
}

/**
 * Sweeps all ACTIVE auto-renewing RecurringSchedules across the database and refills any
 * series whose horizon has fallen within the refill threshold.
 */
export async function extendAllActiveRecurringSchedules(now: Date = new Date()): Promise<ExtendAllResult> {
  const activeSeries = await prisma.recurringSchedule.findMany({
    where: {
      status: "ACTIVE",
      autoRenew: true,
    },
    select: {
      id: true,
    },
  });

  const result: ExtendAllResult = {
    seriesChecked: activeSeries.length,
    seriesExtended: 0,
    appointmentsCreated: 0,
    errors: [],
  };

  for (const s of activeSeries) {
    try {
      const ext = await extendRecurringSchedule(s.id, { now });
      if (ext.createdCount > 0) {
        result.seriesExtended++;
        result.appointmentsCreated += ext.createdCount;
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      result.errors.push(`Series ${s.id}: ${msg}`);
    }
  }

  return result;
}

export interface BackfillResult {
  clientsScanned: number;
  seriesCreated: number;
  appointmentsLinked: number;
  appointmentsGenerated: number;
}

/**
 * Idempotently detects and migrates legacy recurring appointments (seriesId = null)
 * into RecurringSchedule records and immediately extends them to the full rolling horizon.
 */
export async function backfillLegacyRecurringSchedules(now: Date = new Date()): Promise<BackfillResult> {
  // Only scan clients that currently have at least one unlinked SCHEDULED appointment
  const clientsWithScheduled = await prisma.client.findMany({
    where: {
      appointments: {
        some: {
          seriesId: null,
          status: AppointmentStatus.SCHEDULED,
        },
      },
    },
    include: {
      user: {
        select: {
          timezone: true,
        },
      },
      appointments: {
        where: {
          seriesId: null,
          status: {
            in: [AppointmentStatus.SCHEDULED, AppointmentStatus.COMPLETED],
          },
        },
        orderBy: {
          date: "asc",
        },
      },
    },
  });

  const result: BackfillResult = {
    clientsScanned: clientsWithScheduled.length,
    seriesCreated: 0,
    appointmentsLinked: 0,
    appointmentsGenerated: 0,
  };

  for (const client of clientsWithScheduled) {
    const tz = resolveTimezone(client.user?.timezone);
    const candidates = client.appointments.map((apt) => ({
      id: apt.id,
      date: new Date(apt.date),
      price: Number(apt.price),
      durationMinutes: apt.durationMinutes ?? null,
      status: apt.status,
      createdAt: new Date(apt.createdAt),
    }));

    const detectedGroups = detectLegacyRecurringGroups(candidates, tz);

    for (const group of detectedGroups) {
      const createdSeries = await prisma.recurringSchedule.create({
        data: {
          clientId: client.id,
          frequency: group.frequency,
          status: "ACTIVE",
          autoRenew: true,
          startDate: group.startDate,
          timeOfDay: group.timeOfDay,
          dayOfWeek: group.dayOfWeek,
          dayOfMonth: group.dayOfMonth,
          price: new Prisma.Decimal(group.price),
          durationMinutes: group.durationMinutes,
          lastGeneratedDate: group.lastGeneratedDate,
        },
      });

      result.seriesCreated++;

      // Link each appointment in the group with its own date as the scheduledAnchorDate
      const aptMap = new Map(client.appointments.map((a) => [a.id, a]));
      for (const aptId of group.appointmentIds) {
        const apt = aptMap.get(aptId);
        if (!apt) continue;
        await prisma.appointment.update({
          where: { id: aptId },
          data: {
            seriesId: createdSeries.id,
            scheduledAnchorDate: apt.date,
          },
        });
        result.appointmentsLinked++;
      }

      // Immediately extend the migrated series up to the rolling horizon
      const ext = await extendRecurringSchedule(createdSeries.id, { now });
      result.appointmentsGenerated += ext.createdCount;
    }
  }

  return result;
}
