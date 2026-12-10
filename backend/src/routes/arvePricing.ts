import { Router } from "express";
import { getAuth } from "@clerk/express";
import { z } from "zod";
import { prisma } from "../prisma";
import { consumeDealerArveToken, refundDealerArveToken } from "../services/dealerArveUsageService";
import {
  analyzeHybridPrice,
  buildArvePricingInputFromCar,
} from "../services/arve/hybridPricingAssistant";

const router = Router();

const decisionSchema = z.object({
  acceptSuggestedPrice: z.boolean(),
});

const dealerPreviewSchema = z.object({
  make: z.string().trim().min(1).max(80),
  model: z.string().trim().min(1).max(120),
  title: z.string().trim().max(180).optional(),
  year: z.number().int().min(1900).max(2100),
  mileageKm: z.number().int().min(0).nullable().optional(),
  fuelType: z.string().trim().min(1).max(80),
  transmission: z.string().trim().min(1).max(80),
  horsepower: z.number().int().min(0).nullable().optional(),
  engine: z.string().trim().max(120).nullable().optional(),
  trimLevel: z.string().trim().max(120).nullable().optional(),
  color: z.string().trim().max(80).nullable().optional(),
  drivetrain: z.string().trim().max(80).nullable().optional(),
  city: z.string().trim().max(120).optional().default(""),
  isPeriziata: z.boolean().optional().default(false),
  priceEur: z.number().min(0).nullable().optional(),
  coverUrl: z.string().max(12_000_000).nullable().optional(),
});

async function requireOwner(req: any, carId: number) {
  const { userId: clerkUserId } = getAuth(req);

  if (!clerkUserId) {
    const error: any = new Error("Not authenticated");
    error.status = 401;
    throw error;
  }

  const user = await prisma.user.findUnique({
    where: { clerkId: clerkUserId },
  });

  if (!user) {
    const error: any = new Error("User not found");
    error.status = 404;
    throw error;
  }

  const car = await prisma.car.findUnique({
    where: { id: carId },
  });

  if (!car) {
    const error: any = new Error("Car not found");
    error.status = 404;
    throw error;
  }

  if (car.ownerId !== user.id) {
    const error: any = new Error("Not allowed");
    error.status = 403;
    throw error;
  }

  return { user, car };
}

function publicAnalysis(analysis: any) {
  if (!analysis) return null;

  const { rawResponseJson, analysisError, ...safe } = analysis;
  return {
    ...safe,
    fallbackUsed: Boolean(analysisError),
  };
}

/**
 * GET /api/arve/health
 */
router.get("/health", async (_req, res) => {
  try {
    const [marketReferences, dealerReferences, marketObservations] = await Promise.all([
      prisma.arveMarketReference.count(),
      prisma.arveDealerReference.count(),
      prisma.arveMarketObservation.count(),
    ]);

    return res.json({
      ok: true,
      enabled: String(process.env.ARVE_ENABLED || "true").toLowerCase() !== "false",
      openAiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
      model: process.env.OPENAI_MODEL || "gpt-6-luna",
      promptVersion: process.env.ARVE_PROMPT_VERSION || "ascari-arve-v3",
      visionEnabled:
        String(process.env.OPENAI_VISION_ENABLED || "true").toLowerCase() !== "false",
      marketReferences,
      dealerReferences,
      marketObservations,
      marketDatasetReady: marketReferences > 0,
      dealerDatasetReady: dealerReferences > 0,
    });
  } catch (error: any) {
    return res.status(503).json({
      ok: false,
      error: error?.message || "ARVE database non disponibile",
    });
  }
});

/**
 * POST /api/arve/dealer-preview
 * Calcolo temporaneo per il concessionario: non salva auto o analisi.
 */
router.post("/dealer-preview", async (req, res) => {
  const parsed = dealerPreviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Dati auto incompleti o non validi",
      details: parsed.error.flatten(),
    });
  }

  try {
    const { userId: clerkUserId } = getAuth(req);
    if (!clerkUserId) return res.status(401).json({ error: "Non autenticato" });

    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true, dealerProfile: { select: { id: true } } },
    });
    if (!user?.dealerProfile) {
      return res.status(403).json({ error: "Funzione riservata alle concessionarie" });
    }

    const data = parsed.data;
    const input = {
      carId: 0,
      title: data.title || `${data.make} ${data.model} ${data.year}`,
      make: data.make,
      model: data.model,
      year: data.year,
      mileageKm: data.mileageKm ?? null,
      fuelType: data.fuelType,
      transmission: data.transmission,
      horsepower: data.horsepower ?? null,
      engine: data.engine ?? null,
      trimLevel: data.trimLevel ?? null,
      color: data.color ?? null,
      drivetrain: data.drivetrain ?? null,
      city: data.city || "",
      isPeriziata: data.isPeriziata,
      priceEur: data.priceEur ?? null,
      originalOfferPrice1: 0,
      originalOfferPrice2: 0,
      originalOfferPrice3: 0,
      coverUrl: data.coverUrl ?? null,
    };

    let consumedToken: "included" | "extra" | null = null;
    try {
      consumedToken = (await consumeDealerArveToken(user.id)).bucket;
      const result = await analyzeHybridPrice(prisma, input, { persist: false, dealerOnly: true });
      return res.json({
        ok: true,
        carId: 0,
        analysisId: null,
        originalOfferPrice1: 0,
        originalOfferPrice2: 0,
        originalOfferPrice3: 0,
        ...result,
      });
    } catch (error) {
      if (consumedToken) await refundDealerArveToken(user.id, consumedToken);
      throw error;
    }
  } catch (error: any) {
    console.error("POST /api/arve/dealer-preview error:", error);
    return res.status(error?.status || 500).json({
      error: error?.message || "Errore analisi ARVE",
    });
  }
});

/**
 * POST /api/arve/cars/:id/analyze
 */
router.post("/cars/:id/analyze", async (req, res) => {
  const carId = Number(req.params.id);
  let chargedToken: "included" | "extra" | null = null;
  let chargedUserId: string | null = null;

  if (!Number.isFinite(carId) || carId <= 0) {
    return res.status(400).json({ error: "Car id non valido" });
  }

  try {
    const { user, car } = await requireOwner(req, carId);

    if (car.marketStatus !== "AVAILABLE" || car.visuallyRemovedAt) {
      return res.status(400).json({
        error: "ARVE può analizzare soltanto auto disponibili.",
      });
    }

    const force = String(req.query.force || "false").toLowerCase() === "true";
    const existingAnalysis = await prisma.arvePricingAnalysis.findUnique({
      where: { carId },
    });

    if (existingAnalysis && Number(existingAnalysis.dealerPurchasePrice) > 0 && !force) {
      return res.json({
        ok: true,
        cached: true,
        analysisId: existingAnalysis.id,
        ...publicAnalysis(existingAnalysis),
      });
    }

    const dealer = await prisma.dealerProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
    if (dealer) {
      chargedUserId = user.id;
      chargedToken = (await consumeDealerArveToken(user.id)).bucket;
    }

    const input = buildArvePricingInputFromCar(car);
    const result = await analyzeHybridPrice(prisma, input);

    const analysis = await prisma.arvePricingAnalysis.findUnique({
      where: { carId },
    });

    return res.json({
      ok: true,
      cached: false,
      carId,
      analysisId: analysis?.id ?? null,
      originalOfferPrice1: analysis?.originalOfferPrice1 ?? input.originalOfferPrice1,
      originalOfferPrice2: analysis?.originalOfferPrice2 ?? input.originalOfferPrice2,
      originalOfferPrice3: analysis?.originalOfferPrice3 ?? input.originalOfferPrice3,
      ...result,
    });
  } catch (error: any) {
    if (chargedToken && chargedUserId) {
      await refundDealerArveToken(chargedUserId, chargedToken).catch(() => undefined);
    }
    console.error("POST /api/arve/cars/:id/analyze error:", error);
    return res.status(error?.status || 500).json({
      error: error?.message || "Errore analisi ARVE",
    });
  }
});

/**
 * GET /api/arve/cars/:id
 */
router.get("/cars/:id", async (req, res) => {
  const carId = Number(req.params.id);

  if (!Number.isFinite(carId) || carId <= 0) {
    return res.status(400).json({ error: "Car id non valido" });
  }

  try {
    await requireOwner(req, carId);

    const analysis = await prisma.arvePricingAnalysis.findUnique({
      where: { carId },
    });

    if (!analysis) {
      return res.status(404).json({ error: "Analisi ARVE non ancora disponibile" });
    }

    return res.json(publicAnalysis(analysis));
  } catch (error: any) {
    return res.status(error?.status || 500).json({
      error: error?.message || "Errore lettura analisi ARVE",
    });
  }
});

/**
 * POST /api/arve/cars/:id/decision
 */
router.post("/cars/:id/decision", async (req, res) => {
  const carId = Number(req.params.id);

  if (!Number.isFinite(carId) || carId <= 0) {
    return res.status(400).json({ error: "Car id non valido" });
  }

  const parsed = decisionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Decisione ARVE non valida",
      details: parsed.error.flatten(),
    });
  }

  try {
    const { car } = await requireOwner(req, carId);

    if (car.marketStatus !== "AVAILABLE" || car.visuallyRemovedAt) {
      return res.status(400).json({
        error: "Non puoi modificare i prezzi di un'auto venduta.",
      });
    }

    const analysis = await prisma.arvePricingAnalysis.findUnique({
      where: { carId },
    });

    if (!analysis) {
      return res.status(404).json({ error: "Analisi ARVE non trovata" });
    }

    const accepted = parsed.data.acceptSuggestedPrice;

    if (accepted && [analysis.quickSalePrice, analysis.reservePrice, analysis.democraticPrice].some((price) => Number(price) <= 0)) {
      return res.status(409).json({
        error: "Prezzi di vendita ARVE non disponibili. Riesegui l'analisi prima di accettare i suggerimenti.",
      });
    }

    const appliedPrices = accepted
      ? {
          offerPrice1: analysis.quickSalePrice,
          offerPrice2: analysis.reservePrice,
          offerPrice3: analysis.democraticPrice,
        }
      : {
          offerPrice1: analysis.originalOfferPrice1,
          offerPrice2: analysis.originalOfferPrice2,
          offerPrice3: analysis.originalOfferPrice3,
        };

    const [updatedCar, updatedAnalysis] = await prisma.$transaction([
      prisma.car.update({
        where: { id: carId },
        data: { ...appliedPrices, pricingSource: accepted ? "ARVE" : "OWNER" },
      }),
      prisma.arvePricingAnalysis.update({
        where: { carId },
        data: {
          userDecision: accepted ? "ACCEPTED" : "REJECTED",
          appliedOfferPrice1: appliedPrices.offerPrice1,
          appliedOfferPrice2: appliedPrices.offerPrice2,
          appliedOfferPrice3: appliedPrices.offerPrice3,
          decidedAt: new Date(),
        },
      }),
    ]);

    console.log(
      `[ARVE_DECISION] carId=${carId} decision=${
        accepted ? "ACCEPTED" : "REJECTED"
      } applied=${appliedPrices.offerPrice1}/${appliedPrices.offerPrice2}/${appliedPrices.offerPrice3}`
    );

    return res.json({
      ok: true,
      decision: accepted ? "ACCEPTED" : "REJECTED",
      car: updatedCar,
      analysis: publicAnalysis(updatedAnalysis),
    });
  } catch (error: any) {
    console.error("POST /api/arve/cars/:id/decision error:", error);
    return res.status(error?.status || 500).json({
      error: error?.message || "Errore salvataggio decisione ARVE",
    });
  }
});

export default router;
