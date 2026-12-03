"use client";

import { useState } from "react";
import Link from "next/link";
import { endRecurringSchedule } from "@/actions/appointment";
import {
  formatFrequencyLabel,
  getWeekdayName,
  type RecurrenceFrequencyValue,
} from "@/lib/recurrence";

export interface SerializedRecurringSchedule {
  id: string;
  frequency: RecurrenceFrequencyValue;
  status: "ACTIVE" | "ENDED";
  autoRenew: boolean;
  timeOfDay: string;
  dayOfWeek: number;
  dayOfMonth: number;
  price: number;
  lastGeneratedLabel: string | null;
  upcomingCount: number;
}

interface RecurringSchedulesCardProps {
  clientId: string;
  clientName: string;
  schedules: SerializedRecurringSchedule[];
}

export default function RecurringSchedulesCard({
  clientId,
  clientName,
  schedules,
}: RecurringSchedulesCardProps) {
  const [confirmTarget, setConfirmTarget] = useState<SerializedRecurringSchedule | null>(null);
  const [cancelFuture, setCancelFuture] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeSchedules = schedules.filter((s) => s.status === "ACTIVE" && s.autoRenew);

  const formatCadence = (s: SerializedRecurringSchedule) => {
    if (s.frequency === "MONTHLY") {
      return `Day ${s.dayOfMonth} of every month at ${s.timeOfDay}`;
    }
    const prefix = s.frequency === "BIWEEKLY" ? "Every 2nd" : "Every";
    return `${prefix} ${getWeekdayName(s.dayOfWeek)} at ${s.timeOfDay}`;
  };

  const handleOpenEndModal = (schedule: SerializedRecurringSchedule) => {
    setConfirmTarget(schedule);
    setCancelFuture(true);
    setErrorMessage(null);
  };

  const handleConfirmEnd = async () => {
    if (!confirmTarget) return;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const result = await endRecurringSchedule(confirmTarget.id, cancelFuture);
      if (result.success) {
        setConfirmTarget(null);
      } else {
        setErrorMessage(result.message || "Failed to end recurring schedule.");
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className='bg-white p-5 sm:p-6 border border-gray-200 rounded-2xl shadow-xs space-y-4'>
      <div className='flex items-center justify-between gap-2 flex-wrap'>
        <div>
          <h2 className='text-xs font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-1.5'>
            <span>🔁</span>
            <span>Recurring Schedules</span>
          </h2>
          <p className='text-[11px] text-gray-400 mt-0.5'>
            Auto-renews upcoming visits until cancelled.
          </p>
        </div>

        <Link
          href={`/schedule/new?clientId=${clientId}`}
          className='text-[11px] font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition-colors'>
          ＋ New
        </Link>
      </div>

      {activeSchedules.length === 0 ? (
        <div className='bg-gray-50/70 border border-dashed border-gray-200 rounded-xl p-4 text-center space-y-1.5'>
          <p className='text-xs font-medium text-gray-600'>No active recurring schedules</p>
          <p className='text-[11px] text-gray-400'>
            Schedule a weekly, bi-weekly, or monthly cleaning to keep visits auto-renewing.
          </p>
        </div>
      ) : (
        <div className='space-y-3'>
          {activeSchedules.map((schedule) => (
            <div
              key={schedule.id}
              className='p-3.5 rounded-xl border border-blue-100 bg-blue-50/40 space-y-2.5'>
              <div className='flex items-start justify-between gap-2'>
                <div className='space-y-1 min-w-0'>
                  <div className='flex items-center gap-1.5 flex-wrap'>
                    <span className='text-xs font-bold text-blue-900'>
                      {formatFrequencyLabel(schedule.frequency)}
                    </span>
                    <span className='text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200'>
                      Auto-renewing
                    </span>
                  </div>
                  <p className='text-xs text-gray-700 font-medium'>{formatCadence(schedule)}</p>
                </div>

                <span className='text-xs font-bold text-gray-900 shrink-0'>
                  ${schedule.price.toFixed(2)}
                </span>
              </div>

              <div className='flex items-center justify-between gap-2 pt-2 border-t border-blue-100/80 text-[11px]'>
                <span className='text-gray-500'>
                  {schedule.lastGeneratedLabel
                    ? `Scheduled through ${schedule.lastGeneratedLabel}`
                    : `${schedule.upcomingCount} upcoming`}
                </span>
                <button
                  type='button'
                  onClick={() => handleOpenEndModal(schedule)}
                  className='font-semibold text-red-600 hover:text-red-800 hover:underline transition-colors'>
                  End Recurrence
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Confirm End Recurrence Modal */}
      {confirmTarget && (
        <div
          className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-150'
          role='dialog'
          aria-modal='true'
          onClick={() => !isSubmitting && setConfirmTarget(null)}>
          <div
            className='bg-white border border-gray-200 rounded-2xl p-6 max-w-md w-full shadow-xl space-y-4 animate-in zoom-in-95 duration-150'
            onClick={(e) => e.stopPropagation()}>
            <div className='flex items-start justify-between gap-3'>
              <div>
                <h3 className='text-base font-bold text-gray-900'>End Recurring Schedule?</h3>
                <p className='text-xs text-gray-500 mt-0.5'>
                  {clientName} • {formatFrequencyLabel(confirmTarget.frequency)} ({formatCadence(confirmTarget)})
                </p>
              </div>
              <button
                type='button'
                disabled={isSubmitting}
                onClick={() => setConfirmTarget(null)}
                className='text-gray-400 hover:text-gray-600 text-sm font-bold p-1'
                aria-label='Close modal'>
                ✕
              </button>
            </div>

            {errorMessage && (
              <div className='p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700'>
                {errorMessage}
              </div>
            )}

            <p className='text-xs sm:text-sm text-gray-600 leading-relaxed'>
              Ending this recurring schedule stops any new future appointments from being automatically generated.
              Past completed cleanings and invoices are never affected.
            </p>

            <label className='flex items-start gap-2.5 p-3 rounded-xl border border-gray-200 bg-gray-50 cursor-pointer'>
              <input
                type='checkbox'
                checked={cancelFuture}
                onChange={(e) => setCancelFuture(e.target.checked)}
                className='mt-0.5 rounded border-gray-300 text-red-600 focus:ring-red-500'
              />
              <span className='text-xs text-gray-700 leading-snug'>
                <strong className='text-gray-900 block'>
                  Also cancel all {confirmTarget.upcomingCount} upcoming scheduled visit(s)
                </strong>
                Uncheck if you want to keep already-scheduled visits and only stop generating new ones.
              </span>
            </label>

            <div className='flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100'>
              <button
                type='button'
                disabled={isSubmitting}
                onClick={() => setConfirmTarget(null)}
                className='px-3.5 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-xl transition-colors'>
                Keep Schedule
              </button>
              <button
                type='button'
                disabled={isSubmitting}
                onClick={handleConfirmEnd}
                className='px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 active:bg-red-800 rounded-xl transition-colors disabled:opacity-60'>
                {isSubmitting ? "Ending..." : "End Recurrence"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
