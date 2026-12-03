import "dotenv/config";
import { backfillLegacyRecurringSchedules } from "../src/lib/recurrence-service";
import { prisma } from "../src/lib/prisma";

async function main() {
  console.log("Scanning database for legacy recurring appointments...");
  const result = await backfillLegacyRecurringSchedules();
  console.log("Backfill complete:", result);
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
