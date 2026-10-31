"use server";

import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import {
  sanitizeInput,
  formatBsb,
  validateBankDetails,
  BankDetailsErrors,
} from "@/lib/validation";
import { isValidTimezone } from "@/lib/timezone";

export type SettingsActionResult = {
  success: boolean;
  message: string;
  errors?: BankDetailsErrors;
};

export async function getUserBankDetails() {
  const session = await getSession();
  if (!session?.userId) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      name: true,
      email: true,
      bankAccountName: true,
      bankBsb: true,
      bankAccountNo: true,
      payId: true,
      timezone: true,
      homeAddress: true,
      invoiceDueDays: true,
    },
  });

  return user;
}

export async function updateBankDetails(formData: FormData): Promise<SettingsActionResult> {
  try {
    const session = await getSession();
    if (!session?.userId) {
      return { success: false, message: "Unauthorized: Please log in to continue." };
    }

    const rawAccountName = formData.get("bankAccountName") as string;
    const rawBsb = formData.get("bankBsb") as string;
    const rawAccountNo = formData.get("bankAccountNo") as string;
    const rawPayId = formData.get("payId") as string;
    const rawTimezone = formData.get("timezone") as string;
    const rawHomeAddress = formData.get("homeAddress") as string;
    const rawInvoiceDueDays = formData.get("invoiceDueDays");

    const bankAccountName = sanitizeInput(rawAccountName);
    const bankBsb = sanitizeInput(rawBsb);
    const bankAccountNo = sanitizeInput(rawAccountNo);
    const payId = sanitizeInput(rawPayId);
    const timezone = rawTimezone && isValidTimezone(rawTimezone) ? rawTimezone : undefined;
    const homeAddress = sanitizeInput(rawHomeAddress);
    const invoiceDueDaysStr =
      rawInvoiceDueDays !== null && rawInvoiceDueDays !== undefined
        ? sanitizeInput(String(rawInvoiceDueDays))
        : "";

    const validation = validateBankDetails({
      bankAccountName,
      bankBsb,
      bankAccountNo,
      payId,
      invoiceDueDays: invoiceDueDaysStr,
    });

    if (!validation.isValid) {
      const firstError = Object.values(validation.errors)[0] || "Invalid bank details provided.";
      return {
        success: false,
        message: firstError,
        errors: validation.errors,
      };
    }

    const formattedBsbVal = bankBsb ? formatBsb(bankBsb) : null;
    const formattedAccountNo = bankAccountNo ? bankAccountNo.replace(/[\s-]/g, "") : null;

    const updateData: {
      bankAccountName: string | null;
      bankBsb: string | null;
      bankAccountNo: string | null;
      payId: string | null;
      timezone?: string;
      homeAddress: string | null;
      invoiceDueDays?: number;
    } = {
      bankAccountName: bankAccountName || null,
      bankBsb: formattedBsbVal,
      bankAccountNo: formattedAccountNo,
      payId: payId || null,
      homeAddress: homeAddress || null,
    };

    if (timezone) {
      updateData.timezone = timezone;
    }

    if (invoiceDueDaysStr !== "") {
      updateData.invoiceDueDays = parseInt(invoiceDueDaysStr, 10);
    }

    await prisma.user.update({
      where: { id: session.userId },
      data: updateData,
    });

    // Synchronize pending invoices with updated bank details
    await prisma.invoice.updateMany({
      where: {
        client: { userId: session.userId },
        status: "PENDING",
      },
      data: {
        paymentAccountName: updateData.bankAccountName,
        paymentBsb: updateData.bankBsb,
        paymentAccountNo: updateData.bankAccountNo,
        paymentPayId: updateData.payId,
      },
    });

    revalidatePath("/settings");
    revalidatePath("/invoices");
    revalidatePath("/");

    return {
      success: true,
      message: "Bank details saved successfully! They will now appear on your invoices.",
    };
  } catch (error) {
    console.error("Failed to update bank details:", error);
    return {
      success: false,
      message: "An error occurred while saving bank details.",
    };
  }
}
