import type { PrismaClient } from "@prisma/client";
import { clerkClient } from "@clerk/express";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function syncInspectionDebtLifecycle(prisma: PrismaClient) {
  const now = new Date();
  const openDebts = await prisma.inspectionRequest.findMany({
    where: {
      report: { isNot: null },
      sellerPaymentStatus: { not: "PAID" },
      sellerPaymentDueAt: { not: null },
      car: { marketStatus: { notIn: ["SOLD_PENDING_REMOVAL", "REMOVED_AFTER_SALE"] } },
    },
    select: { sellerId: true, sellerPaymentDueAt: true, seller: { select: { email: true, clerkId: true, accountStatus: true } } },
  });

  const earliestBySeller = new Map<string, { dueAt: Date; email: string; accountStatus: string; clerkId: string }>();
  for (const debt of openDebts) {
    if (!debt.sellerPaymentDueAt) continue;
    const current = earliestBySeller.get(debt.sellerId);
    if (!current || debt.sellerPaymentDueAt < current.dueAt) {
      earliestBySeller.set(debt.sellerId, {
        dueAt: debt.sellerPaymentDueAt,
        email: debt.seller.email.toLowerCase(),
        accountStatus: debt.seller.accountStatus,
        clerkId: debt.seller.clerkId,
      });
    }
  }

  for (const [sellerId, debt] of earliestBySeller) {
    const overdueDays = Math.floor((now.getTime() - debt.dueAt.getTime()) / DAY_MS);
    const status = overdueDays < 0 ? "ACTIVE" : overdueDays < 5 ? "QUARANTINE" : overdueDays < 15 ? "BLOCKED" : "DELETED";
    await prisma.user.updateMany({
      where: { id: sellerId, OR: [{ accountStatus: { not: status } }, { paymentDueAt: { not: debt.dueAt } }] },
      data: { accountStatus: status, paymentDueAt: debt.dueAt, accountStatusChangedAt: now },
    });
    if (status === "DELETED") {
      await prisma.emailBlacklist.upsert({
        where: { email: debt.email },
        create: { email: debt.email, expiresAt: new Date(now.getTime() + 365 * DAY_MS), reason: "Saldo perizia non pagato" },
        update: {},
      });
      if (debt.accountStatus !== "DELETED") {
        try {
          await clerkClient.users.deleteUser(debt.clerkId);
        } catch (error) {
          // Il blocco locale resta effettivo anche se la cancellazione Clerk non è raggiungibile.
          console.error(`[INSPECTION DEBT] Cancellazione Clerk fallita per seller=${sellerId}:`, error);
        }
      }
    }
  }
}

export function startInspectionDebtLifecycleJob(prisma: PrismaClient, intervalMinutes = 60) {
  const run = () => syncInspectionDebtLifecycle(prisma).catch((error) => {
    console.error("[INSPECTION DEBT] Errore aggiornamento stato account:", error);
  });
  void run();
  return setInterval(run, Math.max(1, intervalMinutes) * 60 * 1000);
}
