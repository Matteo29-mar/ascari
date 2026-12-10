import { prisma } from "../prisma";
import { getDealerPlanState } from "./dealerSubscriptionService";

export function getDealerArveBillingPeriod() {
  const now = new Date();
  const fallbackStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return {
    start: fallbackStart,
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

export async function getDealerArveTokenSummary(userId: string) {
  const state = await getDealerPlanState(userId, { reconcile: false });
  const period = getDealerArveBillingPeriod();
  const usage = await prisma.dealerArveUsage.upsert({
    where: { dealerProfileId_periodStart: { dealerProfileId: state.dealer.id, periodStart: period.start } },
    create: { dealerProfileId: state.dealer.id, periodStart: period.start, periodEnd: period.end },
    update: {},
  });
  const purchased = state.plan
    ? await prisma.dealerAddonPurchase.aggregate({
        where: { dealerProfileId: state.dealer.id, type: "TOKEN", validUntil: { gt: new Date() } },
        _sum: { quantity: true },
      })
    : { _sum: { quantity: 0 } };
  const extraTotal = purchased._sum.quantity || 0;
  const includedTotal = state.monthlyArveTokens || 0;
  return {
    includedTotal,
    includedUsed: usage.includedUsed,
    includedRemaining: Math.max(0, includedTotal - usage.includedUsed),
    extraTotal,
    extraUsed: usage.extraUsed,
    extraRemaining: Math.max(0, extraTotal - usage.extraUsed),
    periodStart: period.start,
    periodEnd: period.end,
  };
}

export async function consumeDealerArveToken(userId: string) {
  const state = await getDealerPlanState(userId, { reconcile: false });
  if (!state.plan) {
    const error: any = new Error("È necessario un piano concessionario attivo per usare i token ARVE.");
    error.status = 402;
    error.code = "DEALER_SUBSCRIPTION_REQUIRED";
    throw error;
  }
  const period = getDealerArveBillingPeriod();
  const usage = await prisma.dealerArveUsage.upsert({
    where: { dealerProfileId_periodStart: { dealerProfileId: state.dealer.id, periodStart: period.start } },
    create: { dealerProfileId: state.dealer.id, periodStart: period.start, periodEnd: period.end },
    update: {},
  });

  if (usage.includedUsed < state.monthlyArveTokens) {
    const updated = await prisma.dealerArveUsage.updateMany({
      where: { id: usage.id, includedUsed: usage.includedUsed },
      data: { includedUsed: { increment: 1 } },
    });
    if (updated.count === 1) return { bucket: "included" as const };
    return consumeDealerArveToken(userId);
  }

  const purchased = await prisma.dealerAddonPurchase.aggregate({
    where: { dealerProfileId: state.dealer.id, type: "TOKEN", validUntil: { gt: new Date() } },
    _sum: { quantity: true },
  });
  const extraTotal = purchased._sum.quantity || 0;
  if (usage.extraUsed >= extraTotal) {
    const error: any = new Error("Hai esaurito i token ARVE del mese. Acquista un pacchetto nella sezione Shop dei tuoi piani.");
    error.status = 402;
    error.code = "DEALER_ARVE_TOKENS_EXHAUSTED";
    throw error;
  }
  const updated = await prisma.dealerArveUsage.updateMany({
    where: { id: usage.id, extraUsed: usage.extraUsed },
    data: { extraUsed: { increment: 1 } },
  });
  if (updated.count === 1) return { bucket: "extra" as const };
  return consumeDealerArveToken(userId);
}

export async function refundDealerArveToken(userId: string, bucket: "included" | "extra") {
  const state = await getDealerPlanState(userId, { reconcile: false });
  const period = getDealerArveBillingPeriod();
  if (bucket === "included") {
    await prisma.dealerArveUsage.updateMany({
      where: { dealerProfileId: state.dealer.id, periodStart: period.start, includedUsed: { gt: 0 } },
      data: { includedUsed: { decrement: 1 } },
    });
  } else {
    await prisma.dealerArveUsage.updateMany({
      where: { dealerProfileId: state.dealer.id, periodStart: period.start, extraUsed: { gt: 0 } },
      data: { extraUsed: { decrement: 1 } },
    });
  }
}
