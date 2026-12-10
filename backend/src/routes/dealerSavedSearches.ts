import { Router } from "express";
import { getAuth } from "@clerk/express";
import { prisma } from "../prisma";
import { ensureUserInDb } from "../lib/authUser";
import { getDealerPlanState } from "../services/dealerSubscriptionService";
import { findSavedSearchCars, PREMIUM_DEALER_PLAN } from "../services/dealerSavedSearchService";

const router = Router();

function optionalInt(value: any) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function strings(value: any) {
  return Array.isArray(value) ? value.map((v) => String(v).trim()).filter(Boolean) : [];
}

async function requirePremiumDealer(req: any) {
  const { userId: clerkId } = getAuth(req);
  if (!clerkId) {
    const error: any = new Error("Non autenticato"); error.status = 401; throw error;
  }
  const user = await ensureUserInDb(clerkId);
  const state = await getDealerPlanState(user.id, { reconcile: false });
  if (state.plan !== PREMIUM_DEALER_PLAN) {
    const error: any = new Error("Le ricerche personalizzate sono disponibili con il piano Premium (ADVANCED).");
    error.status = 403; error.code = "DEALER_PREMIUM_REQUIRED"; throw error;
  }
  if (state.dealer.latitude == null || state.dealer.longitude == null) {
    const error: any = new Error("Imposta una sede valida con coordinate nel profilo concessionaria prima di usare le ricerche geolocalizzate.");
    error.status = 400; error.code = "DEALER_LOCATION_REQUIRED"; throw error;
  }
  return { user, state };
}

function normalizePayload(body: any) {
  const radius = optionalInt(body?.radiusKm) ?? 70;
  const payload = {
    name: String(body?.name || "Ricerca personalizzata").trim().slice(0, 120) || "Ricerca personalizzata",
    brands: strings(body?.brands),
    models: strings(body?.models),
    fuelTypes: strings(body?.fuelTypes),
    transmissions: strings(body?.transmissions),
    yearMin: optionalInt(body?.yearMin),
    yearMax: optionalInt(body?.yearMax),
    mileageMin: optionalInt(body?.mileageMin),
    mileageMax: optionalInt(body?.mileageMax),
    horsepowerMin: optionalInt(body?.horsepowerMin),
    horsepowerMax: optionalInt(body?.horsepowerMax),
    priceMin: optionalInt(body?.priceMin),
    priceMax: optionalInt(body?.priceMax),
    radiusKm: Math.min(300, Math.max(1, radius)),
    notificationsEnabled: body?.notificationsEnabled !== false,
  };

  const pairs: Array<[string, number | null, number | null]> = [
    ["anno", payload.yearMin, payload.yearMax],
    ["chilometraggio", payload.mileageMin, payload.mileageMax],
    ["potenza", payload.horsepowerMin, payload.horsepowerMax],
    ["prezzo", payload.priceMin, payload.priceMax],
  ];
  for (const [label, min, max] of pairs) {
    if (min != null && max != null && min > max) {
      const error: any = new Error(`Intervallo ${label} non valido: il minimo supera il massimo.`);
      error.status = 400; throw error;
    }
  }
  return payload;
}

router.get("/", async (req, res) => {
  try {
    const { state } = await requirePremiumDealer(req);
    const searches = await prisma.dealerSavedSearch.findMany({
      where: { dealerProfileId: state.dealer.id },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { matches: true } } },
    });
    return res.json({ ok: true, searches, center: { latitude: state.dealer.latitude, longitude: state.dealer.longitude, label: state.dealer.address } });
  } catch (e: any) {
    return res.status(e?.status || 500).json({ code: e?.code, error: e?.message || "Errore ricerche dealer" });
  }
});

router.post("/", async (req, res) => {
  try {
    const { state } = await requirePremiumDealer(req);
    const payload = normalizePayload(req.body);
    const search = await prisma.dealerSavedSearch.create({ data: { ...payload, dealerProfileId: state.dealer.id } });
    return res.status(201).json({ ok: true, search });
  } catch (e: any) {
    return res.status(e?.status || 500).json({ code: e?.code, error: e?.message || "Errore salvataggio ricerca" });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const { state } = await requirePremiumDealer(req);
    const current = await prisma.dealerSavedSearch.findFirst({ where: { id: req.params.id, dealerProfileId: state.dealer.id } });
    if (!current) return res.status(404).json({ error: "Ricerca non trovata" });
    const search = await prisma.dealerSavedSearch.update({ where: { id: current.id }, data: normalizePayload(req.body) });
    return res.json({ ok: true, search });
  } catch (e: any) {
    return res.status(e?.status || 500).json({ code: e?.code, error: e?.message || "Errore modifica ricerca" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const { state } = await requirePremiumDealer(req);
    const current = await prisma.dealerSavedSearch.findFirst({ where: { id: req.params.id, dealerProfileId: state.dealer.id } });
    if (!current) return res.status(404).json({ error: "Ricerca non trovata" });
    await prisma.dealerSavedSearch.delete({ where: { id: current.id } });
    return res.json({ ok: true });
  } catch (e: any) {
    return res.status(e?.status || 500).json({ code: e?.code, error: e?.message || "Errore eliminazione ricerca" });
  }
});

router.get("/:id/results", async (req, res) => {
  try {
    const { state } = await requirePremiumDealer(req);
    const search = await prisma.dealerSavedSearch.findFirst({ where: { id: req.params.id, dealerProfileId: state.dealer.id } });
    if (!search) return res.status(404).json({ error: "Ricerca non trovata" });

    const all = await findSavedSearchCars(search, state.dealer);
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSizeRaw = Math.max(1, Number(req.query.pageSize || 6));
    const pageSize = pageSizeRaw <= 6 ? 6 : pageSizeRaw <= 9 ? 9 : 12;
    const start = (page - 1) * pageSize;
    const items = all.slice(start, start + pageSize).map((car: any) => ({
      id: car.id,
      make: car.make,
      model: car.model,
      title: car.title,
      year: car.year,
      priceEur: car.priceEur,
      offerPrice1: car.offerPrice1,
      offerPrice2: car.offerPrice2,
      offerPrice3: car.offerPrice3,
      mileageKm: car.mileageKm,
      fuelType: car.fuelType,
      transmission: car.transmission,
      city: car.city,
      latitude: car.latitude,
      longitude: car.longitude,
      coverUrl: car.coverUrl,
      photos: car.photos,
      isPeriziata: car.isPeriziata,
      periziaDocUrl: car.periziaDocUrl,
      periziaUploadedAt: car.periziaUploadedAt,
      paymentEnabled: car.paymentEnabled,
      paymentStatus: car.paymentStatus,
      marketStatus: car.marketStatus,
      soldAt: car.soldAt,
      removalScheduledAt: car.removalScheduledAt,
      visuallyRemovedAt: car.visuallyRemovedAt,
      createdAt: car.createdAt,
      distanceKm: car.distanceKm,
      sellerType: "PRIVATE",
      likedByMe: false,
      owner: car.owner ? { clerkId: car.owner.clerkId } : undefined,
    }));

    return res.json({
      ok: true,
      search,
      center: { latitude: state.dealer.latitude, longitude: state.dealer.longitude, label: state.dealer.address },
      items,
      total: all.length,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(all.length / pageSize)),
    });
  } catch (e: any) {
    return res.status(e?.status || 500).json({ code: e?.code, error: e?.message || "Errore risultati ricerca" });
  }
});

export default router;
