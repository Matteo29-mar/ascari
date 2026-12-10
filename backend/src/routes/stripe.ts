// backend/src/routes/stripe.ts

import { Router } from "express";
import { getAuth } from "@clerk/express";
import { prisma } from "../prisma";
import { ensureUserInDb } from "../lib/authUser";
import { stripe, computeAscariFee, buildFrontendUrl } from "../lib/stripe";
import { markCarAsSoldPendingRemoval } from "../lib/carSaleLifecycle";

const router = Router();

const ASCARI_FEE_PERCENT = 10;
const INSPECTION_CASHOUT_AMOUNT_EUR = 120;

function computeSalePaymentBreakdown(salePriceEur: number, inspectionFeeEur: number) {
  const gross = Math.round(Number(salePriceEur));
  const ascariFeeEur = Math.round((gross * ASCARI_FEE_PERCENT) / 100);
  const sellerNetEur = Math.max(gross - ascariFeeEur - inspectionFeeEur, 0);

  return {
    salePriceEur: gross,
    ascariFeeEur,
    inspectionFeeEur,
    sellerNetEur,
  };
}

async function requireMe(req: any) {
  const { userId: clerkId } = getAuth(req);

  if (!clerkId) {
    const err: any = new Error("Not authenticated");
    err.status = 401;
    throw err;
  }

  const me = await ensureUserInDb(clerkId);
  return me;
}

function mapStripeStatus(user: any) {
  const onboardingCompleted =
    !!user?.stripeDetailsSubmitted &&
    !!user?.stripeChargesEnabled &&
    !!user?.stripePayoutsEnabled;

  let status: "NOT_STARTED" | "PENDING" | "ENABLED" = "NOT_STARTED";

  if (user?.stripeAccountId) status = "PENDING";
  if (onboardingCompleted) status = "ENABLED";

  return {
    accountId: user?.stripeAccountId ?? null,
    status,
    chargesEnabled: !!user?.stripeChargesEnabled,
    payoutsEnabled: !!user?.stripePayoutsEnabled,
    detailsSubmitted: !!user?.stripeDetailsSubmitted,
    onboardingCompleted,
  };
}

function normalizeFrontendPath(path?: string | null) {
  const value = String(path || "/payments").trim();

  if (!value.startsWith("/")) {
    return "/payments";
  }

  if (value.startsWith("//")) {
    return "/payments";
  }

  return value;
}

async function getOrCreateConnectedAccount(user: any) {
  if (user.stripeAccountId) {
    return user.stripeAccountId;
  }

  const account = await stripe.accounts.create({
    type: "express",
    email: user.email,
    metadata: {
      ascariUserId: user.id,
      clerkId: user.clerkId,
    },
  });

  await prisma.user.update({
    where: { id: user.id },
    data: {
      stripeAccountId: account.id,
      stripeAccountStatus: "PENDING",
    },
  });

  return account.id;
}

async function createAccountLink(params: {
  user: any;
  returnPath?: string | null;
}) {
  const stripeAccountId = await getOrCreateConnectedAccount(params.user);
  const safePath = normalizeFrontendPath(params.returnPath);

  const accountLink = await stripe.accountLinks.create({
    account: stripeAccountId,
    refresh_url: buildFrontendUrl(safePath),
    return_url: buildFrontendUrl(safePath),
    type: "account_onboarding",
  });

  return {
    ok: true,
    url: accountLink.url,
    accountId: stripeAccountId,
  };
}

async function syncStripeAccountToDb(userId: string, stripeAccountId: string) {
  const account = await stripe.accounts.retrieve(stripeAccountId);

  const completed =
    !!account.details_submitted &&
    !!account.charges_enabled &&
    !!account.payouts_enabled;

  const updatedUser = await prisma.user.update({
    where: { id: userId },
    data: {
      stripeAccountStatus: completed ? "ENABLED" : "PENDING",
      stripeChargesEnabled: !!account.charges_enabled,
      stripePayoutsEnabled: !!account.payouts_enabled,
      stripeDetailsSubmitted: !!account.details_submitted,
      stripeOnboardingCompletedAt: completed ? new Date() : null,
      paymentsEnabledAt: completed ? new Date() : null,
    },
  });

  return updatedUser;
}

function isStripeUserReady(user: any) {
  return (
    !!user?.stripeAccountId &&
    !!user?.stripeChargesEnabled &&
    !!user?.stripePayoutsEnabled &&
    !!user?.stripeDetailsSubmitted
  );
}

function buildCarSnapshot(car: any) {
  return {
    id: car.id,
    make: car.make,
    model: car.model,
    title: car.title,
    year: car.year,

    offerPrice1: car.offerPrice1,
    offerPrice2: car.offerPrice2,
    offerPrice3: car.offerPrice3,

    trimLevel: car.trimLevel,
    priceEur: car.priceEur,
    color: car.color,
    transmission: car.transmission,
    fuelType: car.fuelType,
    engine: car.engine,
    horsepower: car.horsepower,
    torqueNm: car.torqueNm,
    drivetrain: car.drivetrain,
    seats: car.seats,
    doors: car.doors,
    description: car.description,
    mileageKm: car.mileageKm,
    photos: car.photos,
    coverUrl: car.coverUrl,

    isPeriziata: car.isPeriziata,
    periziaDocUrl: car.periziaDocUrl,
    periziaUploadedAt: car.periziaUploadedAt,

    locationText: car.locationText,
    city: car.city,
    country: car.country,
    latitude: car.latitude,
    longitude: car.longitude,

    createdAt: car.createdAt,
    updatedAt: car.updatedAt,
  };
}

function buildInspectionSnapshotFromCar(car: any) {
  const reports = Array.isArray(car.inspectionReports) ? car.inspectionReports : [];

  if (reports.length <= 0) {
    return null;
  }

  const latestReport = reports[0];

  return {
    reportId: latestReport.id,
    inspectionRequestId: latestReport.inspectionRequestId,

    title: latestReport.title,
    overallStatus: latestReport.overallStatus,
    plate: latestReport.plate,
    vin: latestReport.vin,
    km: latestReport.km,
    inspectionDate: latestReport.inspectionDate,
    location: latestReport.location,

    bodyworkNotes: latestReport.bodyworkNotes,
    interiorNotes: latestReport.interiorNotes,
    engineNotes: latestReport.engineNotes,
    mechanicsNotes: latestReport.mechanicsNotes,
    tiresNotes: latestReport.tiresNotes,
    electronicsNotes: latestReport.electronicsNotes,
    testDriveNotes: latestReport.testDriveNotes,
    defectsFound: latestReport.defectsFound,
    finalOpinion: latestReport.finalOpinion,
    estimatedValue: latestReport.estimatedValue,

    inspectorUserId: latestReport.inspectorUserId,
    createdAt: latestReport.createdAt,
    updatedAt: latestReport.updatedAt,
  };
}

async function createSaleHistoryIfNeeded(params: {
  paymentId: number;
  stripePaymentIntentId: string;
  stripeChargeId?: string | null;
}) {
  const payment = await prisma.payment.findUnique({
    where: { id: params.paymentId },
    include: {
      buyer: true,
      seller: true,
      car: {
        include: {
          owner: true,
          inspectionReports: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      },
    },
  });

  if (!payment) {
    throw new Error("Pagamento non trovato per creazione storico");
  }

  if (payment.status !== "SUCCEEDED") {
    return null;
  }

  const existingHistory = await prisma.saleHistory.findUnique({
    where: {
      paymentId: payment.id,
    },
  });

  if (existingHistory) {
    return existingHistory;
  }

  const carSnapshot = buildCarSnapshot(payment.car);
  const inspectionSnapshot = buildInspectionSnapshotFromCar(payment.car);

  const now = payment.paidAt ?? new Date();

  const history = await prisma.$transaction(async (tx) => {
    const createdHistory = await tx.saleHistory.create({
      data: {
        carId: payment.carId,
        buyerId: payment.buyerId,
        sellerId: payment.sellerId,
        paymentId: payment.id,

        amountEur: payment.amountEur,
        ascariFeeEur: payment.ascariFeeEur,
        inspectionFeeEur: payment.inspectionFeeEur ?? 0,
        transportFeeEur: payment.transportFeeEur ?? 0,
        sellerNetEur: payment.sellerNetEur,
        currency: payment.currency || "eur",

        carSnapshot,
        inspectionSnapshot: inspectionSnapshot ?? undefined,

        stripePaymentIntentId: params.stripePaymentIntentId,
        stripeChargeId: params.stripeChargeId ?? payment.stripeChargeId ?? null,
        soldAt: now,
      },
    });

    await markCarAsSoldPendingRemoval({
      prisma: tx,
      carId: payment.carId,
      paymentId: payment.id,
      saleHistoryId: createdHistory.id,
      soldAt: now,
    });

    await tx.offer.updateMany({
      where: {
        carId: payment.carId,
        status: "PENDING",
      },
      data: {
        status: "CLOSED_SOLD",
      },
    });

    return createdHistory;
  });

  return history;
}

// =========================
// ACCOUNT STATUS
// =========================
router.get("/account/status", async (req, res) => {
  try {
    const me = await requireMe(req);

    if (!me.stripeAccountId) {
      return res.json({
        accountId: null,
        status: "NOT_STARTED",
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: false,
        onboardingCompleted: false,
      });
    }

    const updatedUser = await syncStripeAccountToDb(me.id, me.stripeAccountId);
    return res.json(mapStripeStatus(updatedUser));
  } catch (e: any) {
    console.error("GET /stripe/account/status error:", e);
    return res.status(e?.status || 500).json({
      error: e?.message || "Errore recupero stato Stripe",
    });
  }
});

// =========================
// ACCOUNT ONBOARDING
// body opzionale: { returnPath: "/payments" | "/inspector/payments" }
// =========================
router.post("/account/onboarding-link", async (req, res) => {
  try {
    const me = await requireMe(req);

    const accountLink = await createAccountLink({
      user: me,
      returnPath: req.body?.returnPath ?? "/payments",
    });

    return res.json(accountLink);
  } catch (e: any) {
    console.error("POST /stripe/account/onboarding-link error:", e);
    return res.status(e?.status || 500).json({
      error: e?.message || "Errore creazione onboarding Stripe",
    });
  }
});

router.post("/account/refresh-link", async (req, res) => {
  try {
    const me = await requireMe(req);

    const accountLink = await createAccountLink({
      user: me,
      returnPath: req.body?.returnPath ?? "/payments",
    });

    return res.json(accountLink);
  } catch (e: any) {
    console.error("POST /stripe/account/refresh-link error:", e);
    return res.status(e?.status || 500).json({
      error: e?.message || "Errore refresh onboarding Stripe",
    });
  }
});

// =========================
// CASHOUT PERIZIATORE - ARCHIVIO TRANSAZIONI
// GET /api/stripe/inspector-cashouts
// =========================
router.get("/inspector-cashouts", async (req, res) => {
  try {
    const me = await requireMe(req);

    const cashouts = await prisma.inspectorCashout.findMany({
      where: {
        inspectorUserId: me.id,
      },
      orderBy: {
        createdAt: "desc",
      },
      include: {
        report: {
          include: {
            car: {
              select: {
                id: true,
                make: true,
                model: true,
                year: true,
                coverUrl: true,
              },
            },
          },
        },
      },
    });

    return res.json({
      ok: true,
      cashouts,
    });
  } catch (e: any) {
    console.error("GET /stripe/inspector-cashouts error:", e);
    return res.status(e?.status || 500).json({
      error: e?.message || "Errore recupero cashout periziatore",
    });
  }
});

// =========================
// CASHOUT PERIZIATORE - RICHIESTA 120€
// POST /api/stripe/inspection-reports/:reportId/cashout
// =========================
router.post("/inspection-reports/:reportId/cashout", async (req, res) => {
  try {
    const me = await requireMe(req);

    const reportId = Number(req.params.reportId);
    if (!Number.isFinite(reportId) || reportId <= 0) {
      return res.status(400).json({ error: "ID report non valido" });
    }

    const report = await prisma.inspectionReport.findFirst({
      where: {
        id: reportId,
        inspectorUserId: me.id,
      },
      include: {
        car: {
          select: {
            id: true,
            make: true,
            model: true,
            year: true,
            marketStatus: true,
          },
        },
        inspectionRequest: {
          select: {
            quotedPriceCents: true,
            sellerPaymentStatus: true,
            seller: { select: { accountStatus: true } },
          },
        },
        cashout: true,
      },
    });

    if (!report) {
      return res.status(404).json({
        error: "Report non trovato o non autorizzato",
      });
    }

    const saleCompleted = ["SOLD_PENDING_REMOVAL", "REMOVED_AFTER_SALE"].includes(report.car.marketStatus);
    const sellerSettled = report.inspectionRequest.sellerPaymentStatus === "PAID";
    const sellerAccountDeleted = report.inspectionRequest.seller.accountStatus === "DELETED";
    if (!saleCompleted && !sellerSettled && !sellerAccountDeleted) {
      return res.status(409).json({
        code: "INSPECTION_CASHOUT_LOCKED",
        error: "Il cashout si sblocca quando l’auto viene venduta o quando il venditore salda la perizia.",
      });
    }

    if (report.cashout) {
      return res.json({
        ok: true,
        alreadyRequested: true,
        cashout: report.cashout,
        message:
          report.cashout.status === "PAID"
            ? "Cashout già richiesto per questo report."
            : "Cashout già presente per questo report.",
      });
    }

    let currentUser = me;

    if (!currentUser.stripeAccountId) {
      const accountLink = await createAccountLink({
        user: currentUser,
        returnPath: "/inspector/payments",
      });

      return res.status(409).json({
        ok: false,
        needsOnboarding: true,
        accountLinkUrl: accountLink.url,
        message: "Completa prima i dati di pagamento Stripe.",
      });
    }

    currentUser = await syncStripeAccountToDb(
      currentUser.id,
      currentUser.stripeAccountId
    );

    if (!isStripeUserReady(currentUser)) {
      const accountLink = await createAccountLink({
        user: currentUser,
        returnPath: "/inspector/payments",
      });

      return res.status(409).json({
        ok: false,
        needsOnboarding: true,
        accountLinkUrl: accountLink.url,
        message: "Completa prima i dati di pagamento Stripe.",
      });
    }

    const amountEur = Math.max(0, Math.round(report.inspectionRequest.quotedPriceCents / 100)) || INSPECTION_CASHOUT_AMOUNT_EUR;
    const amountCents = amountEur * 100;

    const stripeAccountId = currentUser.stripeAccountId;

      if (!stripeAccountId) {
        return res.status(400).json({
          ok: false,
          error: "Account Stripe periziatore non collegato",
        });
      }

      const transfer = await stripe.transfers.create({
        amount: amountCents,
        currency: "eur",
        destination: stripeAccountId,
        description: `ASCARI cashout perizia report #${report.id}`,
        metadata: {
          ascariType: "INSPECTION_CASHOUT",
          ascariReportId: String(report.id),
          ascariInspectorUserId: currentUser.id,
        },
      });

    const cashout = await prisma.inspectorCashout.create({
      data: {
        reportId: report.id,
        inspectorUserId: currentUser.id,
        amountEur,
        currency: "eur",
        status: "PAID",
        stripeTransferId: transfer.id,
        stripeAccountId: currentUser.stripeAccountId,
        paidAt: new Date(),
      },
    });

    return res.json({
      ok: true,
      cashout,
      transferId: transfer.id,
      amountEur,
      message:
        `La richiesta di cashout è partita, riceverai sul tuo conto ${amountEur} euro.`,
    });
  } catch (e: any) {
    console.error("POST /stripe/inspection-reports/:reportId/cashout error:", e);

    return res.status(e?.statusCode || e?.status || 500).json({
      error:
        e?.message ||
        "Errore richiesta cashout. Verifica che il saldo Stripe di Ascari sia disponibile.",
    });
  }
});

// Pagamento della perizia da parte del venditore quando la vendita non si è conclusa.
router.post("/inspection-requests/:requestId/checkout", async (req, res) => {
  try {
    const me = await requireMe(req);
    const requestId = Number(req.params.requestId);
    const inspection = await prisma.inspectionRequest.findFirst({
      where: { id: requestId, sellerId: me.id, report: { isNot: null } },
      include: { car: { select: { marketStatus: true } }, inspector: { include: { user: { select: { name: true, email: true } } } } },
    });
    if (!inspection) return res.status(404).json({ error: "Perizia non trovata o non pagabile." });
    if (["SOLD_PENDING_REMOVAL", "REMOVED_AFTER_SALE"].includes(inspection.car.marketStatus)) {
      return res.status(409).json({ error: "La vendita è stata completata; il costo della perizia è già gestito nella vendita." });
    }
    if (inspection.sellerPaymentStatus === "PAID") return res.json({ ok: true, paid: true });

    if (inspection.sellerCheckoutSessionId) {
      const current = await stripe.checkout.sessions.retrieve(inspection.sellerCheckoutSessionId);
      if (current.status === "open" && current.url) return res.json({ url: current.url });
    }

    const amountCents = Math.max(50, Math.round(inspection.quotedPriceCents));
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: me.email,
      line_items: [{
        price_data: {
          currency: "eur",
          product_data: { name: `Saldo perizia veicolo #${inspection.carId}`, description: `${inspection.inspector.workshopName} · ${inspection.inspector.user.email}` },
          unit_amount: amountCents,
        },
        quantity: 1,
      }],
      success_url: buildFrontendUrl("/history?inspection_payment=success&session_id={CHECKOUT_SESSION_ID}"),
      cancel_url: buildFrontendUrl("/history?inspection_payment=cancelled"),
      metadata: { ascariType: "INSPECTION_SELLER_DEBT", requestId: String(inspection.id), sellerId: me.id },
    });

    await prisma.inspectionRequest.update({
      where: { id: inspection.id },
      data: {
        sellerPaymentStatus: "PENDING",
        sellerCheckoutSessionId: session.id,
        sellerPaymentDueAt: inspection.sellerPaymentDueAt ?? new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      },
    });
    return res.json({ url: session.url });
  } catch (error: any) {
    console.error("POST /stripe/inspection-requests/:requestId/checkout error:", error);
    return res.status(error?.status || 500).json({ error: error?.message || "Errore creazione pagamento perizia." });
  }
});

router.get("/inspection-payments/:sessionId", async (req, res) => {
  try {
    const me = await requireMe(req);
    const session = await stripe.checkout.sessions.retrieve(String(req.params.sessionId));
    if (session.metadata?.ascariType !== "INSPECTION_SELLER_DEBT" || session.metadata?.sellerId !== me.id) {
      return res.status(403).json({ error: "Pagamento non accessibile." });
    }
    if (session.payment_status === "paid") {
      const requestId = Number(session.metadata.requestId);
      await prisma.inspectionRequest.updateMany({
        where: { id: requestId, sellerId: me.id },
        data: { sellerPaymentStatus: "PAID", sellerPaidAt: new Date(), sellerPaymentDueAt: null },
      });
      await prisma.user.update({ where: { id: me.id }, data: { accountStatus: "ACTIVE", paymentDueAt: null, accountStatusChangedAt: new Date() } });
    }
    return res.json({ paid: session.payment_status === "paid" });
  } catch (error: any) {
    console.error("GET /stripe/inspection-payments/:sessionId error:", error);
    return res.status(error?.status || 500).json({ error: error?.message || "Errore verifica pagamento." });
  }
});

// =========================
// CONFIG PAGAMENTO AUTO
// =========================
router.post("/cars/:carId/configure", async (req, res) => {
  try {
    const me = await requireMe(req);

    const carId = Number(req.params.carId);
    if (!Number.isFinite(carId) || carId <= 0) {
      return res.status(400).json({ error: "carId non valido" });
    }

    const salePriceEur = Number(req.body?.salePriceEur);
    if (!Number.isFinite(salePriceEur) || salePriceEur <= 0) {
      return res.status(400).json({ error: "Prezzo vendita non valido" });
    }

    const car = await prisma.car.findUnique({
      where: { id: carId },
      include: { owner: true },
    });

    if (!car) {
      return res.status(404).json({ error: "Auto non trovata" });
    }

    if (car.ownerId !== me.id) {
      return res.status(403).json({
        error: "Non puoi configurare il pagamento di questa auto",
      });
    }

    if (car.paymentStatus === "SOLD" || car.marketStatus !== "AVAILABLE") {
      return res.status(400).json({
        error: "Questa auto risulta già venduta",
      });
    }

    if (!me.stripeAccountId) {
      return res.status(400).json({
        error: "Prima devi abilitare i pagamenti Stripe dal tuo profilo",
      });
    }

    const syncedUser = await syncStripeAccountToDb(me.id, me.stripeAccountId);

    const paymentsReady =
      syncedUser.stripeChargesEnabled &&
      syncedUser.stripePayoutsEnabled &&
      syncedUser.stripeDetailsSubmitted;

    if (!paymentsReady) {
      return res.status(400).json({
        error: "Il tuo account Stripe non è ancora completamente abilitato",
      });
    }

    const selectedInspection = await prisma.inspectionRequest.findFirst({
      where: { carId, status: { not: "CANCELLED" } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { quotedPriceCents: true },
    });
    const inspectionFeeEur = selectedInspection
      ? Math.round(selectedInspection.quotedPriceCents / 100)
      : (car.isPeriziata ? (car.inspectionFeeEur ?? INSPECTION_CASHOUT_AMOUNT_EUR) : 0);
    const amounts = computeSalePaymentBreakdown(salePriceEur, inspectionFeeEur);
    const transportRequested = req.body?.transportRequested === true;
    const transportSetting = transportRequested
      ? await prisma.platformSetting.findUnique({ where: { key: "TRANSPORT_FEE_EUR" } })
      : null;
    const configuredTransportFee = Number(transportSetting?.value);
    const transportFeeEur = transportRequested
      ? (Number.isFinite(configuredTransportFee) && configuredTransportFee > 0 ? Math.round(configuredTransportFee) : 150)
      : 0;

    const updatedCar = await prisma.car.update({
      where: { id: carId },
      data: {
        paymentEnabled: true,
        salePriceEur: amounts.salePriceEur,
        ascariFeeEur: amounts.ascariFeeEur,
        inspectionFeeEur: amounts.inspectionFeeEur,
        transportRequested,
        transportFeeEur,
        sellerNetEur: amounts.sellerNetEur,
        paymentStatus: "CONFIGURED",
        paymentConfiguredAt: new Date(),
      },
    });

    return res.json({
      ok: true,
      car: updatedCar,
      breakdown: { ...amounts, transportRequested, transportFeeEur, totalPayableEur: amounts.salePriceEur + transportFeeEur },
    });
  } catch (e: any) {
    console.error("POST /stripe/cars/:carId/configure error:", e);
    return res.status(e?.status || 500).json({
      error: e?.message || "Errore configurazione pagamento auto",
    });
  }
});

// =========================
// CREA PAYMENT INTENT REALE
// =========================
router.post("/cars/:carId/create-payment-intent", async (req, res) => {
  try {
    const me = await requireMe(req);

    const carId = Number(req.params.carId);
    if (!Number.isFinite(carId) || carId <= 0) {
      return res.status(400).json({ error: "carId non valido" });
    }

    const car = await prisma.car.findUnique({
      where: { id: carId },
      include: {
        owner: true,
      },
    });

    if (!car) {
      return res.status(404).json({ error: "Auto non trovata" });
    }

    const buyerDealerProfile = await prisma.dealerProfile.findUnique({
      where: { userId: me.id },
      select: { id: true },
    });
    const audienceMatches = buyerDealerProfile
      ? car.audience === "DEALERS" || car.audience === "BOTH"
      : car.audience === "PRIVATE" || car.audience === "BOTH";
    if (!audienceMatches) return res.status(404).json({ error: "Auto non trovata" });

    if (car.ownerId === me.id) {
      return res.status(400).json({
        error: "Non puoi acquistare la tua stessa auto",
      });
    }

    if (
      car.paymentStatus === "SOLD" ||
      car.marketStatus !== "AVAILABLE" ||
      car.dealerPlanSuspended
    ) {
      return res.status(400).json({
        error: car.dealerPlanSuspended
          ? "Questa auto non è temporaneamente disponibile nel piano della concessionaria"
          : "Auto già venduta",
      });
    }

    if (
      !car.paymentEnabled ||
      !car.salePriceEur ||
      !car.ascariFeeEur ||
      !car.sellerNetEur
    ) {
      return res.status(400).json({
        error: "Il venditore non ha ancora configurato il pagamento per questa auto",
      });
    }

    if (!car.owner?.stripeAccountId) {
      return res.status(400).json({
        error: "Il venditore non ha un account Stripe collegato",
      });
    }

    const seller = await syncStripeAccountToDb(
      car.owner.id,
      car.owner.stripeAccountId
    );

    const sellerReady =
      seller.stripeChargesEnabled &&
      seller.stripePayoutsEnabled &&
      seller.stripeDetailsSubmitted;

    if (!sellerReady) {
      return res.status(400).json({
        error: "Il venditore non ha ancora completato l’abilitazione Stripe",
      });
    }

    const transportFeeEur = car.transportRequested ? (car.transportFeeEur ?? 150) : 0;
    const totalPayableEur = car.salePriceEur + transportFeeEur;
    const amountCents = Math.round(totalPayableEur * 100);
    const applicationFeeCents = Math.round(
      ((car.ascariFeeEur ?? 0) + (car.inspectionFeeEur ?? 0) + transportFeeEur) * 100
    );

    const alreadySucceeded = await prisma.payment.findFirst({
      where: {
        carId: car.id,
        status: "SUCCEEDED",
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (alreadySucceeded) {
      return res.status(400).json({
        error: "Auto già venduta",
      });
    }

    const existingPending = await prisma.payment.findFirst({
      where: {
        carId: car.id,
        buyerId: me.id,
        status: {
          in: [
            "CREATED",
            "REQUIRES_PAYMENT_METHOD",
            "REQUIRES_CONFIRMATION",
            "REQUIRES_ACTION",
            "PROCESSING",
          ],
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (existingPending?.stripePaymentIntentId) {
      const existingIntent = await stripe.paymentIntents.retrieve(
        existingPending.stripePaymentIntentId
      );

      return res.json({
        ok: true,
        paymentId: existingPending.id,
        paymentIntentId: existingIntent.id,
        clientSecret: existingIntent.client_secret,
        status: existingIntent.status,
      });
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountCents,
      currency: "eur",
      automatic_payment_methods: {
        enabled: true,
      },
      application_fee_amount: applicationFeeCents,
      transfer_data: {
        destination: car.owner.stripeAccountId,
      },
      metadata: {
        ascariCarId: String(car.id),
        ascariBuyerId: me.id,
        ascariSellerId: car.ownerId,
      },
    });

    const savedPayment = await prisma.payment.create({
      data: {
        carId: car.id,
        buyerId: me.id,
        sellerId: car.ownerId,
        stripePaymentIntentId: paymentIntent.id,
        stripeClientSecret: paymentIntent.client_secret ?? null,
        amountEur: totalPayableEur,
        ascariFeeEur: car.ascariFeeEur,
        inspectionFeeEur: car.inspectionFeeEur ?? 0,
        transportFeeEur,
        sellerNetEur: car.sellerNetEur,
        currency: "eur",
        status: (paymentIntent.status || "CREATED").toUpperCase(),
      },
    });

    return res.json({
      ok: true,
      paymentId: savedPayment.id,
      paymentIntentId: paymentIntent.id,
      clientSecret: paymentIntent.client_secret,
      status: paymentIntent.status,
    });
  } catch (e: any) {
    console.error("POST /stripe/cars/:carId/create-payment-intent error:", e);
    return res.status(e?.statusCode || e?.status || 500).json({
      error: e?.message || "Errore creazione PaymentIntent",
    });
  }
});

// =========================
// LEGGE STATO PAGAMENTO
// QUI VIENE CREATO LO STORICO QUANDO IL PAGAMENTO È SUCCEEDED
// =========================
router.get("/payments/:paymentId/status", async (req, res) => {
  try {
    const me = await requireMe(req);

    const paymentId = Number(req.params.paymentId);
    if (!Number.isFinite(paymentId) || paymentId <= 0) {
      return res.status(400).json({ error: "paymentId non valido" });
    }

    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
    });

    if (!payment) {
      return res.status(404).json({ error: "Pagamento non trovato" });
    }

    if (payment.buyerId !== me.id && payment.sellerId !== me.id) {
      return res.status(403).json({ error: "Pagamento non accessibile" });
    }

    const paymentIntent = await stripe.paymentIntents.retrieve(
      payment.stripePaymentIntentId,
      {
        expand: ["latest_charge"],
      }
    );

    const latestCharge =
      paymentIntent.latest_charge && typeof paymentIntent.latest_charge !== "string"
        ? paymentIntent.latest_charge
        : null;

    const applicationFeeId =
      latestCharge?.application_fee && typeof latestCharge.application_fee === "string"
        ? latestCharge.application_fee
        : null;

    const newStatus = (paymentIntent.status || payment.status).toUpperCase();

    const updated = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: newStatus,
        stripeChargeId: latestCharge?.id ?? payment.stripeChargeId ?? null,
        stripeApplicationFeeId:
          applicationFeeId ?? payment.stripeApplicationFeeId ?? null,
        paidAt:
          paymentIntent.status === "succeeded" && !payment.paidAt
            ? new Date()
            : payment.paidAt,
      },
    });

    let saleHistory = null;

    if (paymentIntent.status === "succeeded") {
      saleHistory = await createSaleHistoryIfNeeded({
        paymentId: updated.id,
        stripePaymentIntentId: paymentIntent.id,
        stripeChargeId: latestCharge?.id ?? null,
      });
    }

    return res.json({
      ok: true,
      payment: updated,
      paymentIntentStatus: paymentIntent.status,
      saleHistory,
    });
  } catch (e: any) {
    console.error("GET /stripe/payments/:paymentId/status error:", e);
    return res.status(e?.statusCode || e?.status || 500).json({
      error: e?.message || "Errore lettura stato pagamento",
    });
  }
});

// =========================
// RIMBORSO BASE
// =========================
router.post("/payments/:paymentId/refund", async (req, res) => {
  try {
    const me = await requireMe(req);

    const paymentId = Number(req.params.paymentId);
    if (!Number.isFinite(paymentId) || paymentId <= 0) {
      return res.status(400).json({ error: "paymentId non valido" });
    }

    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
    });

    if (!payment) {
      return res.status(404).json({ error: "Pagamento non trovato" });
    }

    if (payment.sellerId !== me.id && payment.buyerId !== me.id) {
      return res.status(403).json({
        error: "Non puoi rimborsare questo pagamento",
      });
    }

    const paymentIntent = await stripe.paymentIntents.retrieve(
      payment.stripePaymentIntentId,
      {
        expand: ["latest_charge"],
      }
    );

    const latestCharge =
      paymentIntent.latest_charge && typeof paymentIntent.latest_charge !== "string"
        ? paymentIntent.latest_charge
        : null;

    if (!latestCharge?.id) {
      return res.status(400).json({
        error: "Charge Stripe non trovata per questo pagamento",
      });
    }

    const refund = await stripe.refunds.create({
      charge: latestCharge.id,
      reverse_transfer: true,
      refund_application_fee: true,
    });

    const updated = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: "REFUNDED",
        refundedAt: new Date(),
      },
    });

    await prisma.car.update({
      where: { id: payment.carId },
      data: {
        paymentStatus: "REFUNDED",
      },
    });

    return res.json({
      ok: true,
      refundId: refund.id,
      payment: updated,
    });
  } catch (e: any) {
    console.error("POST /stripe/payments/:paymentId/refund error:", e);
    return res.status(e?.statusCode || e?.status || 500).json({
      error: e?.message || "Errore rimborso pagamento",
    });
  }
});

export default router;
