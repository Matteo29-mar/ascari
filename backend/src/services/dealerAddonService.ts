import Stripe from "stripe";
import { prisma } from "../prisma";
import { stripe } from "../lib/stripe";

export const DEALER_ADDONS = {
  DEVICE_1: { type: "DEVICE", quantity: 1, amountEur: 7.99, priceEnv: "STRIPE_DEALER_ADDON_DEVICE_PRICE_ID", title: "1 dispositivo aggiuntivo · 1 mese" },
  TOKEN_10: { type: "TOKEN", quantity: 10, amountEur: 33, priceEnv: "STRIPE_DEALER_ADDON_TOKEN_10_PRICE_ID", title: "10 token ARVE · 1 mese" },
  TOKEN_20: { type: "TOKEN", quantity: 20, amountEur: 60, priceEnv: "STRIPE_DEALER_ADDON_TOKEN_20_PRICE_ID", title: "20 token ARVE · 1 mese" },
  TOKEN_30: { type: "TOKEN", quantity: 30, amountEur: 80, priceEnv: "STRIPE_DEALER_ADDON_TOKEN_30_PRICE_ID", title: "30 token ARVE · 1 mese" },
} as const;

export type DealerAddonSku = keyof typeof DEALER_ADDONS;

export function isDealerAddonSku(value: unknown): value is DealerAddonSku {
  return typeof value === "string" && value in DEALER_ADDONS;
}

export async function validateDealerAddonPrice(sku: DealerAddonSku) {
  const addon = DEALER_ADDONS[sku];
  const priceId = process.env[addon.priceEnv];
  if (!priceId) {
    const error: any = new Error(`${addon.priceEnv} non configurato nel backend`);
    error.status = 503;
    throw error;
  }
  const price = await stripe.prices.retrieve(priceId);
  const valid = price.active && price.currency.toLowerCase() === "eur" &&
    price.unit_amount === Math.round(addon.amountEur * 100) && !price.recurring;
  if (!valid) {
    const error: any = new Error(`Il Price Stripe per ${addon.title} deve essere un pagamento singolo di €${addon.amountEur}.`);
    error.status = 503;
    throw error;
  }
  return { addon, price };
}

export async function fulfillDealerAddonCheckout(session: Stripe.Checkout.Session) {
  const skuValue = session.metadata?.ascariAddonSku;
  if (session.mode !== "payment" || session.payment_status !== "paid" || !isDealerAddonSku(skuValue)) return null;
  const sku = skuValue;
  const addon = DEALER_ADDONS[sku];
  const dealerProfileId = session.metadata?.ascariDealerProfileId;
  const expiresAtSeconds = Number(session.metadata?.ascariValidUntil);
  if (!dealerProfileId || !Number.isFinite(expiresAtSeconds) || expiresAtSeconds <= Date.now() / 1000) {
    throw new Error("Metadati acquisto extra non validi o abbonamento scaduto.");
  }
  const stripePaymentIntentId = typeof session.payment_intent === "string"
    ? session.payment_intent
    : session.payment_intent?.id || null;
  return prisma.dealerAddonPurchase.upsert({
    where: { stripeSessionId: session.id },
    create: {
      dealerProfileId,
      type: addon.type,
      quantity: addon.quantity,
      amountCents: Math.round(addon.amountEur * 100),
      stripeSessionId: session.id,
      stripePaymentIntentId,
      validUntil: new Date(expiresAtSeconds * 1000),
    },
    update: {},
  });
}
