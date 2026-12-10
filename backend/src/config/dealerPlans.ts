export type DealerPlanCode = "STARTER" | "MIDDLE" | "ADVANCED";

export type DealerPlanDefinition = {
  code: DealerPlanCode;
  name: string;
  monthlyPriceEur: number;
  maxActiveCars: number | null;
  maxDevices: number;
  monthlyArveTokens: number;
  statsEnabled: boolean;
  stripePriceId: string | null;
  legacyStripePriceIds: string[];
  features: string[];
};

export function getDealerPlans(): Record<DealerPlanCode, DealerPlanDefinition> {
  return {
    STARTER: {
      code: "STARTER",
      name: "Starter",
      monthlyPriceEur: 125,
      maxActiveCars: 50,
      maxDevices: 1,
      monthlyArveTokens: 10,
      statsEnabled: false,
      stripePriceId: process.env.STRIPE_DEALER_STARTER_PRICE_ID || null,
      legacyStripePriceIds: (process.env.STRIPE_DEALER_STARTER_LEGACY_PRICE_IDS || "")
        .split(",").map((id) => id.trim()).filter(Boolean),
      features: [
        "Fino a 50 auto inserite manualmente",
        "10 token ARVE al mese",
        "1 dispositivo collegato",
        "Garage concessionaria pubblico per vendite ai privati",
      ],
    },
    MIDDLE: {
      code: "MIDDLE",
      name: "Middle",
      monthlyPriceEur: 225,
      maxActiveCars: null,
      maxDevices: 3,
      monthlyArveTokens: 50,
      statsEnabled: true,
      stripePriceId: process.env.STRIPE_DEALER_MIDDLE_PRICE_ID || null,
      legacyStripePriceIds: (process.env.STRIPE_DEALER_MIDDLE_LEGACY_PRICE_IDS || "")
        .split(",").map((id) => id.trim()).filter(Boolean),
      features: [
        "Auto inserite manualmente illimitate",
        "50 token ARVE al mese",
        "Fino a 3 dispositivi collegati",
        "Statistiche per ogni auto",
        "Garage concessionaria pubblico per vendite B2B e B2C",
      ],
    },
    ADVANCED: {
      code: "ADVANCED",
      name: "Advanced",
      monthlyPriceEur: 425,
      maxActiveCars: null,
      maxDevices: 5,
      monthlyArveTokens: 100,
      statsEnabled: true,
      stripePriceId: process.env.STRIPE_DEALER_ADVANCED_PRICE_ID || null,
      legacyStripePriceIds: (process.env.STRIPE_DEALER_ADVANCED_LEGACY_PRICE_IDS || "")
        .split(",").map((id) => id.trim()).filter(Boolean),
      features: [
        "Auto in vendita illimitate",
        "100 token ARVE al mese",
        "Fino a 5 dispositivi collegati",
        "Statistiche per ogni auto",
        "Ricerche personalizzate geolocalizzate con notifiche email",
        "Garage concessionaria pubblico per vendite B2B e B2C",
      ],
    },
  };
}

export function isDealerPlanCode(value: unknown): value is DealerPlanCode {
  return value === "STARTER" || value === "MIDDLE" || value === "ADVANCED";
}

export function isPaidDealerPlan(plan: unknown): plan is DealerPlanCode {
  return plan === "STARTER" || plan === "MIDDLE" || plan === "ADVANCED";
}

export function getPlanByStripePriceId(priceId?: string | null): DealerPlanCode | null {
  if (!priceId) return null;
  const plans = getDealerPlans();
  if (plans.STARTER.stripePriceId === priceId || plans.STARTER.legacyStripePriceIds.includes(priceId)) return "STARTER";
  if (plans.MIDDLE.stripePriceId === priceId || plans.MIDDLE.legacyStripePriceIds.includes(priceId)) return "MIDDLE";
  if (plans.ADVANCED.stripePriceId === priceId || plans.ADVANCED.legacyStripePriceIds.includes(priceId)) return "ADVANCED";
  return null;
}

export function getPublicDealerPlans() {
  const plans = getDealerPlans();
  return (Object.keys(plans) as DealerPlanCode[]).map((code) => ({
    code: plans[code].code,
    name: plans[code].name,
    monthlyPriceEur: plans[code].monthlyPriceEur,
    maxActiveCars: plans[code].maxActiveCars,
    maxDevices: plans[code].maxDevices,
    monthlyArveTokens: plans[code].monthlyArveTokens,
    statsEnabled: plans[code].statsEnabled,
    features: plans[code].features,
  }));
}
