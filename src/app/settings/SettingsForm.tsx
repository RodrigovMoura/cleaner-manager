"use client";

import { useState, useTransition, useSyncExternalStore } from "react";
import { updateBankDetails } from "@/actions/settings";
import { BankDetailsErrors } from "@/lib/validation";
import { AUSTRALIAN_TIMEZONES, DEFAULT_TIMEZONE } from "@/lib/timezone";
import AddressAutocomplete from "@/components/AddressAutocomplete";

interface BankDetailsData {
  name: string;
  email: string;
  bankAccountName: string | null;
  bankBsb: string | null;
  bankAccountNo: string | null;
  payId: string | null;
  timezone?: string | null;
  homeAddress?: string | null;
  invoiceDueDays?: number | null;
}

interface SettingsFormProps {
  initialData: BankDetailsData | null;
}

const DUE_DAYS_PRESETS = [
  { label: "Same day", value: 0 },
  { label: "1 day", value: 1 },
  { label: "3 days", value: 3 },
  { label: "7 days", value: 7 },
  { label: "14 days", value: 14 },
  { label: "30 days", value: 30 },
] as const;

const emptySubscribe = () => () => {};

export default function SettingsForm({ initialData }: SettingsFormProps) {
  const [formData, setFormData] = useState({
    bankAccountName: initialData?.bankAccountName || initialData?.name || "",
    bankBsb: initialData?.bankBsb || "",
    bankAccountNo: initialData?.bankAccountNo || "",
    payId: initialData?.payId || "",
    timezone: initialData?.timezone || DEFAULT_TIMEZONE,
    homeAddress: initialData?.homeAddress || "",
    invoiceDueDays: String(initialData?.invoiceDueDays ?? 7),
  });

  const browserTz = useSyncExternalStore(
    emptySubscribe,
    () => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
      } catch {
        return null;
      }
    },
    () => null,
  );

  const [errors, setErrors] = useState<BankDetailsErrors>({});
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(
    null
  );

  const handleBsbChange = (value: string) => {
    // Automatically clean non-digits and insert hyphen after 3 digits if typed continuously
    const clean = value.replace(/[^\d-]/g, "");
    const digitsOnly = clean.replace(/\D/g, "").slice(0, 6);

    let formatted = digitsOnly;
    if (digitsOnly.length > 3) {
      formatted = `${digitsOnly.slice(0, 3)}-${digitsOnly.slice(3)}`;
    }

    setFormData((prev) => ({ ...prev, bankBsb: formatted }));
    if (errors.bankBsb) setErrors((prev) => ({ ...prev, bankBsb: undefined }));
  };

  const handleAccountNoChange = (value: string) => {
    const clean = value.replace(/[^\d\s]/g, "").slice(0, 12);
    setFormData((prev) => ({ ...prev, bankAccountNo: clean }));
    if (errors.bankAccountNo) setErrors((prev) => ({ ...prev, bankAccountNo: undefined }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrors({});

    const submitData = new FormData();
    submitData.append("bankAccountName", formData.bankAccountName);
    submitData.append("bankBsb", formData.bankBsb);
    submitData.append("bankAccountNo", formData.bankAccountNo);
    submitData.append("payId", formData.payId);
    submitData.append("timezone", formData.timezone);
    submitData.append("homeAddress", formData.homeAddress);
    submitData.append("invoiceDueDays", formData.invoiceDueDays);

    startTransition(async () => {
      try {
        const res = await updateBankDetails(submitData);
        if (res.success) {
          setFeedback({ type: "success", message: res.message });
        } else {
          setFeedback({ type: "error", message: res.message });
          if (res.errors) {
            setErrors(res.errors);
          }
        }
      } catch (err) {
        console.error("Error saving bank details:", err);
        setFeedback({
          type: "error",
          message: "Failed to connect to the server. Please try again.",
        });
      }
    });
  };

  const isConfigured = Boolean(formData.bankBsb && formData.bankAccountNo);

  return (
    <div className='grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'>
      {/* Left Column: Form */}
      <div className='lg:col-span-7 bg-white border border-gray-200 rounded-2xl p-5 sm:p-7 shadow-xs'>
        <form onSubmit={handleSubmit} className='space-y-5'>
          <div>
            <h2 className='text-base sm:text-lg font-bold text-gray-900'>Bank Transfer Details</h2>
            <p className='text-xs text-gray-500 mt-1'>
              These details will be displayed on all generated invoices and automated reminder emails.
            </p>
          </div>

          {feedback && (
            <div
              className={`p-3.5 rounded-xl border text-xs sm:text-sm font-medium flex items-center gap-2.5 ${
                feedback.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-800"
              }`}>
              <span>{feedback.type === "success" ? "✓" : "⚠️"}</span>
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Account Name */}
          <div className='space-y-1.5'>
            <label htmlFor='bankAccountName' className='block text-xs font-bold text-gray-700 uppercase tracking-wider'>
              Account Name <span className='text-red-500'>*</span>
            </label>
            <input
              id='bankAccountName'
              type='text'
              value={formData.bankAccountName}
              onChange={(e) => {
                setFormData((prev) => ({ ...prev, bankAccountName: e.target.value }));
                if (errors.bankAccountName) setErrors((prev) => ({ ...prev, bankAccountName: undefined }));
              }}
              placeholder='e.g. Rodrigo Moura or Moura Cleaning Services'
              className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                errors.bankAccountName ? "border-red-300 focus:ring-red-400" : "border-gray-200"
              }`}
            />
            {errors.bankAccountName && (
              <p className='text-xs text-red-600 font-medium'>{errors.bankAccountName}</p>
            )}
            <p className='text-[11px] text-gray-400'>
              The account holder name or registered business name matching your bank account.
            </p>
          </div>

          {/* Grid: BSB and Account Number */}
          <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
            {/* BSB */}
            <div className='space-y-1.5'>
              <label htmlFor='bankBsb' className='block text-xs font-bold text-gray-700 uppercase tracking-wider'>
                BSB <span className='text-red-500'>*</span>
              </label>
              <input
                id='bankBsb'
                type='text'
                value={formData.bankBsb}
                onChange={(e) => handleBsbChange(e.target.value)}
                placeholder='062-000'
                maxLength={7}
                className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.bankBsb ? "border-red-300 focus:ring-red-400" : "border-gray-200"
                }`}
              />
              {errors.bankBsb && <p className='text-xs text-red-600 font-medium'>{errors.bankBsb}</p>}
              <p className='text-[11px] text-gray-400'>6-digit Australian Bank State Branch code.</p>
            </div>

            {/* Account Number */}
            <div className='space-y-1.5'>
              <label
                htmlFor='bankAccountNo'
                className='block text-xs font-bold text-gray-700 uppercase tracking-wider'>
                Account Number <span className='text-red-500'>*</span>
              </label>
              <input
                id='bankAccountNo'
                type='text'
                value={formData.bankAccountNo}
                onChange={(e) => handleAccountNoChange(e.target.value)}
                placeholder='1234 5678'
                className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.bankAccountNo ? "border-red-300 focus:ring-red-400" : "border-gray-200"
                }`}
              />
              {errors.bankAccountNo && (
                <p className='text-xs text-red-600 font-medium'>{errors.bankAccountNo}</p>
              )}
              <p className='text-[11px] text-gray-400'>Usually 6 to 10 digits.</p>
            </div>
          </div>

          {/* PayID (Optional) */}
          <div className='space-y-1.5'>
            <div className='flex items-center justify-between'>
              <label htmlFor='payId' className='block text-xs font-bold text-gray-700 uppercase tracking-wider'>
                PayID <span className='text-gray-400 font-normal lowercase'>(optional)</span>
              </label>
              <span className='text-[11px] text-gray-400'>Instant transfer identifier</span>
            </div>
            <input
              id='payId'
              type='text'
              value={formData.payId}
              onChange={(e) => {
                setFormData((prev) => ({ ...prev, payId: e.target.value }));
                if (errors.payId) setErrors((prev) => ({ ...prev, payId: undefined }));
              }}
              placeholder='e.g. 0412 345 678 or cleaning@business.com.au'
              className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                errors.payId ? "border-red-300 focus:ring-red-400" : "border-gray-200"
              }`}
            />
            {errors.payId && <p className='text-xs text-red-600 font-medium'>{errors.payId}</p>}
            <p className='text-[11px] text-gray-400'>
              Australian PayID registered to your bank (mobile number, email address, or ABN).
            </p>
          </div>

          {/* Invoice Payment Terms (Due Date) */}
          <div className='pt-4 border-t border-gray-100 space-y-3'>
            <div>
              <h3 className='text-sm font-bold text-gray-900'>Invoice Payment Terms (Due Date)</h3>
              <p className='text-xs text-gray-500 mt-0.5'>
                Choose how many days after the cleaning appointment your clients have to pay their invoice before it is marked overdue.
              </p>
            </div>

            <div className='space-y-2.5'>
              <div className='flex flex-wrap gap-2'>
                {DUE_DAYS_PRESETS.map((preset) => {
                  const isSelected = Number(formData.invoiceDueDays) === preset.value && formData.invoiceDueDays !== "";
                  return (
                    <button
                      key={preset.value}
                      type='button'
                      onClick={() => {
                        setFormData((prev) => ({ ...prev, invoiceDueDays: String(preset.value) }));
                        if (errors.invoiceDueDays) setErrors((prev) => ({ ...prev, invoiceDueDays: undefined }));
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        isSelected
                          ? "bg-blue-600 text-white border-blue-600 shadow-2xs"
                          : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                      }`}>
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className='space-y-1.5'>
                <label
                  htmlFor='invoiceDueDays'
                  className='block text-xs font-bold text-gray-700 uppercase tracking-wider'>
                  Days Until Due (0 – 365) <span className='text-red-500'>*</span>
                </label>
                <div className='flex items-center gap-2.5 max-w-xs'>
                  <input
                    id='invoiceDueDays'
                    type='number'
                    min={0}
                    max={365}
                    value={formData.invoiceDueDays}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^\d]/g, "").slice(0, 3);
                      setFormData((prev) => ({ ...prev, invoiceDueDays: val }));
                      if (errors.invoiceDueDays) setErrors((prev) => ({ ...prev, invoiceDueDays: undefined }));
                    }}
                    placeholder='7'
                    className={`w-28 px-3.5 py-2 text-sm bg-white border rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      errors.invoiceDueDays ? "border-red-300 focus:ring-red-400" : "border-gray-200"
                    }`}
                  />
                  <span className='text-xs text-gray-500'>
                    {Number(formData.invoiceDueDays || 0) === 0
                      ? "Due on the same day (upon receipt)"
                      : Number(formData.invoiceDueDays) === 1
                        ? "day after cleaning"
                        : "days after cleaning"}
                  </span>
                </div>
                {errors.invoiceDueDays && (
                  <p className='text-xs text-red-600 font-medium'>{errors.invoiceDueDays}</p>
                )}
              </div>
            </div>
          </div>

          {/* Timezone & Regional Preferences */}
          <div className='pt-4 border-t border-gray-100 space-y-3'>
            <div>
              <h3 className='text-sm font-bold text-gray-900'>Timezone & Regional Schedule</h3>
              <p className='text-xs text-gray-500 mt-0.5'>
                Configures the operational timezone for today&apos;s agenda, calendar views, and automated client notifications.
              </p>
            </div>

            <div className='space-y-1.5'>
              <label htmlFor='timezone' className='block text-xs font-bold text-gray-700 uppercase tracking-wider'>
                Business Timezone <span className='text-red-500'>*</span>
              </label>
              <select
                id='timezone'
                value={formData.timezone}
                onChange={(e) => setFormData((prev) => ({ ...prev, timezone: e.target.value }))}
                className='w-full px-3.5 py-2.5 text-sm bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900'>
                {AUSTRALIAN_TIMEZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Timezone Verification Badge */}
            {browserTz && (
              <div
                className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                  browserTz === formData.timezone
                    ? "bg-emerald-50/70 border-emerald-200 text-emerald-800"
                    : "bg-blue-50/70 border-blue-200 text-blue-800"
                }`}>
                <div className='flex items-center gap-1.5'>
                  <span>{browserTz === formData.timezone ? "✓" : "🌐"}</span>
                  <span>
                    Detected browser timezone: <strong>{browserTz}</strong>
                    {browserTz === formData.timezone && " (Active & Verified)"}
                  </span>
                </div>
                {browserTz !== formData.timezone && (
                  <button
                    type='button'
                    onClick={() => setFormData((prev) => ({ ...prev, timezone: browserTz }))}
                    className='text-xs font-bold underline hover:no-underline text-blue-700 cursor-pointer shrink-0'>
                    Use browser timezone
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Home Address (End-of-Day Route) */}
          <div className='pt-5 border-t border-gray-100 space-y-3'>
            <div className='flex items-start justify-between gap-2'>
              <div>
                <h3 className='text-sm font-bold text-gray-900 flex items-center gap-1.5'>
                  <span>🏠</span>
                  <span>Home Address (End-of-Day Route)</span>
                </h3>
                <p className='text-xs text-gray-500 mt-0.5'>
                  Enables a quick Google Maps shortcut home on your dashboard once all daily cleanings are finished.
                </p>
              </div>
              {formData.homeAddress && (
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(formData.homeAddress)}`}
                  target='_blank'
                  rel='noopener noreferrer'
                  className='text-xs text-blue-600 hover:text-blue-700 font-semibold shrink-0 inline-flex items-center gap-1 py-1 px-2.5 bg-blue-50 hover:bg-blue-100/80 border border-blue-200 rounded-lg transition-colors'>
                  <span>Test Route</span>
                  <svg className='w-3 h-3' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
                    <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='2' d='M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14' />
                  </svg>
                </a>
              )}
            </div>

            <AddressAutocomplete
              name='homeAddress'
              label='Residential Address'
              placeholder='e.g., 14 Example Way, Girrawheen WA 6064'
              value={formData.homeAddress}
              onChange={(val) => setFormData((prev) => ({ ...prev, homeAddress: val }))}
              required={false}
            />
          </div>

          <div className='pt-3 border-t border-gray-100 flex items-center justify-end'>
            <button
              type='submit'
              disabled={isPending}
              className='inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-xl transition-all shadow-xs disabled:opacity-50'>
              {isPending ? (
                <>
                  <span className='animate-spin text-xs'>⏳</span>
                  <span>Saving settings...</span>
                </>
              ) : (
                <>
                  <span>💾</span>
                  <span>Save Settings</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Right Column: Live Invoice Preview */}
      <div className='lg:col-span-5 space-y-4'>
        <div className='bg-gradient-to-br from-gray-50 to-blue-50/40 border border-gray-200 rounded-2xl p-5 shadow-xs space-y-3.5'>
          <div className='flex items-center justify-between'>
            <h3 className='text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5'>
              <span>📄</span>
              <span>Invoice Preview</span>
            </h3>
            {isConfigured ? (
              <span className='inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200'>
                ✓ Ready for Invoices
              </span>
            ) : (
              <span className='inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200'>
                Incomplete Details
              </span>
            )}
          </div>

          <p className='text-xs text-gray-500 leading-relaxed'>
            Here is how your payment instructions will appear inside your customer PDF invoices and email notices:
          </p>

          {/* Render Mock Payment Box */}
          <div className='bg-white border border-gray-200 rounded-xl p-4 space-y-2 shadow-2xs'>
            <div className='border-b border-gray-100 pb-2 flex items-center justify-between'>
              <span className='text-[11px] font-bold text-gray-900 uppercase tracking-wide'>
                How to Pay (Direct Bank Transfer)
              </span>
              <span className='text-[10px] text-gray-400 font-mono'>AUD</span>
            </div>

            <div className='space-y-1.5 text-xs'>
              <div className='flex items-center justify-between'>
                <span className='text-gray-500'>Account Name:</span>
                <span className='font-semibold text-gray-900 text-right truncate max-w-[180px]'>
                  {formData.bankAccountName || <em className='text-gray-300 font-normal'>Not configured</em>}
                </span>
              </div>
              <div className='flex items-center justify-between'>
                <span className='text-gray-500'>BSB:</span>
                <span className='font-mono font-semibold text-gray-900'>
                  {formData.bankBsb || <em className='text-gray-300 font-normal'>000-000</em>}
                </span>
              </div>
              <div className='flex items-center justify-between'>
                <span className='text-gray-500'>Account Number:</span>
                <span className='font-mono font-semibold text-gray-900'>
                  {formData.bankAccountNo || <em className='text-gray-300 font-normal'>1234 5678</em>}
                </span>
              </div>
              {formData.payId && (
                <div className='flex items-center justify-between'>
                  <span className='text-gray-500'>PayID:</span>
                  <span className='font-semibold text-blue-700 text-right truncate max-w-[180px]'>
                    {formData.payId}
                  </span>
                </div>
              )}
              <div className='flex items-center justify-between pt-1 border-t border-gray-100'>
                <span className='text-gray-500'>Payment Terms:</span>
                <span className='font-semibold text-gray-900'>
                  {Number(formData.invoiceDueDays || 0) === 0
                    ? "Due upon receipt"
                    : Number(formData.invoiceDueDays) === 1
                      ? "Due in 1 day"
                      : `Due in ${formData.invoiceDueDays || 7} days`}
                </span>
              </div>
              <div className='flex items-center justify-between pt-1 border-t border-gray-100'>
                <span className='text-gray-500'>Reference:</span>
                <span className='font-mono font-bold text-blue-600'>INV-2026-0042</span>
              </div>
            </div>
          </div>

          <div className='text-[11px] text-gray-400 flex items-start gap-1.5'>
            <span>💡</span>
            <span>
              The reference number is automatically generated with each invoice so you can easily match incoming bank payments.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
