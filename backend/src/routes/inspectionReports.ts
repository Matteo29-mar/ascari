// backend/src/routes/inspectionReports.ts

import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { getAuth } from "@clerk/express";
import { buildPdfBuffer } from "../lib/buildInspection";
import multer from "multer";
import {
  INSPECTION_PHOTO_TYPES,
  deleteInspectionPhoto,
  inspectionPhotoExists,
  inspectionPhotoPublicUrl,
  isInspectionPhotoType,
  putInspectionPhoto,
} from "../lib/inspectionPhotos";

const router = Router();

const inspectionPhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!["image/jpeg", "image/png"].includes(file.mimetype)) {
      return cb(new Error("Sono consentite solo immagini JPG, JPEG o PNG"));
    }
    cb(null, true);
  },
});

const REQUIRED_INSPECTION_POINTS = [
  { pointKey: "bodywork_front", category: "BODYWORK" },
  { pointKey: "bodywork_left", category: "BODYWORK" },
  { pointKey: "bodywork_right", category: "BODYWORK" },
  { pointKey: "bodywork_rear", category: "BODYWORK" },
  { pointKey: "interior_cabin", category: "INTERIOR" },
  { pointKey: "engine_main", category: "ENGINE" },
  { pointKey: "mechanics_front", category: "MECHANICS" },
  { pointKey: "mechanics_rear", category: "MECHANICS" },
  { pointKey: "tires_front_left", category: "TIRES" },
  { pointKey: "tires_rear_left", category: "TIRES" },
  { pointKey: "tires_front_right", category: "TIRES" },
  { pointKey: "tires_rear_right", category: "TIRES" },
  { pointKey: "electronics_main", category: "ELECTRONICS" },
  { pointKey: "test_drive", category: "TEST_DRIVE" },
] as const;


async function getMe(req: any) {
  const { userId: clerkId } = getAuth(req);
  if (!clerkId) {
    const err: any = new Error("Non autenticato");
    err.status = 401;
    throw err;
  }

  const user = await prisma.user.findUnique({ where: { clerkId } });
  if (!user) {
    const err: any = new Error("Utente non presente nel DB");
    err.status = 400;
    throw err;
  }

  const profile = await prisma.inspectorProfile.findUnique({
    where: { userId: user.id },
  });
  if (!profile) {
    const err: any = new Error("Accesso riservato ai periziatori.");
    err.status = 403;
    throw err;
  }

  return { clerkId, user, profile };
}


async function requireOwnedInspection(profileId: string, inspectionRequestId: number) {
  const inspection = await prisma.inspectionRequest.findFirst({
    where: {
      id: inspectionRequestId,
      inspectorId: profileId,
      status: { in: ["CONFIRMED", "DONE"] },
    },
    select: { id: true, status: true, carId: true },
  });
  if (!inspection) {
    const error: any = new Error("Perizia non trovata o non autorizzata");
    error.status = 404;
    throw error;
  }
  return inspection;
}

const externalPdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 15 * 1024 * 1024, fields: 0 },
}).single("file");

async function confirmedAppointment(id: number, profileId: string, userId: string) {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw Object.assign(new Error("ID perizia non valido."), { status: 400 });
  }
  const appointment = await prisma.inspectionRequest.findUnique({
    where: { id },
    select: {
      id: true, carId: true, inspectorId: true, sellerId: true, status: true, startAt: true,
      car: { select: { ownerId: true, make: true, model: true, year: true } },
    },
  });
  if (!appointment) throw Object.assign(new Error("Appuntamento non trovato."), { status: 404 });
  if (appointment.inspectorId !== profileId || appointment.sellerId === userId || appointment.car.ownerId === userId) {
    throw Object.assign(new Error("Solo il periziatore assegnato può salvare il report."), { status: 403 });
  }
  if (appointment.status !== "CONFIRMED") {
    throw Object.assign(new Error("Occorre un appuntamento confermato e ancora da completare."), { status: 409 });
  }
  return appointment;
}

async function completeReport(
  appointment: Awaited<ReturnType<typeof confirmedAppointment>>,
  userId: string,
  details: Omit<Prisma.InspectionReportUncheckedCreateInput, "inspectionRequestId" | "inspectorUserId" | "carId">
) {
  return prisma.$transaction(async tx => {
    const claimed = await tx.inspectionRequest.updateMany({
      where: { id: appointment.id, inspectorId: appointment.inspectorId, status: "CONFIRMED",
        car: { ownerId: { not: userId } }, report: null },
      data: {
        status: "DONE",
        sellerPaymentStatus: "UNPAID",
        sellerPaymentDueAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      },
    });
    if (!claimed.count) {
      throw Object.assign(new Error("Appuntamento modificato o report già salvato."), { status: 409 });
    }
    const report = await tx.inspectionReport.create({
      data: { ...details, inspectionRequestId: appointment.id, inspectorUserId: userId, carId: appointment.carId },
      include: { cashout: true, ratings: { orderBy: { id: "asc" } }, car: true, inspectionRequest: true },
    });
    await tx.car.update({
      where: { id: appointment.carId },
      data: { isPeriziata: true, periziaUploadedAt: report.createdAt, periziaDocUrl: `/cars/${appointment.carId}/perizia/download` },
    });
    return report;
  });
}

router.post("/request/:inspectionRequestId/pdf", async (req, res) => {
  try {
    const { user, profile } = await getMe(req);
    const appointment = await confirmedAppointment(Number(req.params.inspectionRequestId), profile.id, user.id);
    await new Promise<void>((resolve, reject) => {
      externalPdfUpload(req, res, error => {
        if (!error) return resolve();
        const tooLarge = error.code === "LIMIT_FILE_SIZE";
        reject(Object.assign(new Error(tooLarge ? "Il PDF supera il limite di 15 MB." : "Seleziona un solo PDF."),
          { status: tooLarge ? 413 : 400 }));
      });
    });
    const file = req.file;
    if (!file || !/^%PDF-\d\.\d/.test(file.buffer.toString("ascii", 0, 8))
      || !file.buffer.subarray(-1024).includes(Buffer.from("%%EOF"))) {
      return res.status(400).json({ error: "Seleziona un documento PDF valido e completo." });
    }
    const fileName = file.originalname.split(/[\\/]/).pop()?.slice(0, 240) || "report.pdf";
    const { make, model, year } = appointment.car;
    const report = await completeReport(appointment, user.id, {
      title: `Report ${make} ${model} ${year}`, inspectionDate: appointment.startAt,
      externalPdf: { create: { fileName, content: Buffer.from(file.buffer) } },
    });
    return res.status(201).json({ ok: true, report });
  } catch (e: any) {
    return res.status(e?.status || 500).json({ error: e?.message || "Errore salvataggio PDF." });
  }
});

/** Foto perizia su S3. Nessun blob o URL viene salvato in PostgreSQL. */
router.get("/request/:inspectionRequestId/photos", async (req, res) => {
  try {
    const { profile } = await getMe(req);
    const inspectionRequestId = Number(req.params.inspectionRequestId);
    if (!inspectionRequestId) return res.status(400).json({ error: "ID perizia non valido" });
    await requireOwnedInspection(profile.id, inspectionRequestId);

    const photos = await Promise.all(
      INSPECTION_PHOTO_TYPES.map(async (type) => ({
        type,
        exists: await inspectionPhotoExists(inspectionRequestId, type),
        url: inspectionPhotoPublicUrl(inspectionRequestId, type),
      }))
    );
    return res.json({ ok: true, photos });
  } catch (e: any) {
    return res.status(e?.status || 500).json({ error: e?.message || "Errore caricamento foto perizia" });
  }
});

router.post(
  "/request/:inspectionRequestId/photos/:type",
  inspectionPhotoUpload.single("file"),
  async (req, res) => {
    try {
      const { profile } = await getMe(req);
      const inspectionRequestId = Number(req.params.inspectionRequestId);
      const type = String(req.params.type || "").toLowerCase();
      if (!inspectionRequestId) return res.status(400).json({ error: "ID perizia non valido" });
      if (!isInspectionPhotoType(type)) return res.status(400).json({ error: "Tipo foto non valido" });
      if (!req.file) return res.status(400).json({ error: "Foto mancante" });

      await requireOwnedInspection(profile.id, inspectionRequestId);
      const url = await putInspectionPhoto(inspectionRequestId, type, req.file.buffer, req.file.mimetype);
      return res.json({ ok: true, type, url: `${url}?v=${Date.now()}` });
    } catch (e: any) {
      return res.status(e?.status || 500).json({ error: e?.message || "Errore upload foto perizia" });
    }
  }
);

router.delete("/request/:inspectionRequestId/photos/:type", async (req, res) => {
  try {
    const { profile } = await getMe(req);
    const inspectionRequestId = Number(req.params.inspectionRequestId);
    const type = String(req.params.type || "").toLowerCase();
    if (!inspectionRequestId) return res.status(400).json({ error: "ID perizia non valido" });
    if (!isInspectionPhotoType(type)) return res.status(400).json({ error: "Tipo foto non valido" });
    await requireOwnedInspection(profile.id, inspectionRequestId);
    await deleteInspectionPhoto(inspectionRequestId, type);
    return res.json({ ok: true });
  } catch (e: any) {
    return res.status(e?.status || 500).json({ error: e?.message || "Errore eliminazione foto perizia" });
  }
});

/**
 * GET /api/inspection-reports/pending
 * Perizie confermate, assegnate al periziatore, senza report
 */
router.get("/pending", async (req, res) => {
  try {
    const { profile, user } = await getMe(req);

    const requests = await prisma.inspectionRequest.findMany({
      where: {
        inspectorId: profile.id,
        status: "CONFIRMED",
        sellerId: { not: user.id },
        car: { ownerId: { not: user.id } },
        report: null,
      },
      orderBy: { startAt: "asc" },
      include: {
        car: {
          select: {
            id: true,
            make: true,
            model: true,
            title: true,
            year: true,
            mileageKm: true,
            coverUrl: true,
            city: true,
          },
        },
        seller: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    return res.json({ ok: true, requests });
  } catch (e: any) {
    console.error(e);
    return res.status(e?.status || 500).json({ error: e?.message || "Errore server" });
  }
});

/**
 * GET /api/inspection-reports/archive
 * Archivio report del periziatore
 */
router.get("/archive", async (req, res) => {
  try {
    const { user } = await getMe(req);

    const reports = await prisma.inspectionReport.findMany({
      where: {
        inspectorUserId: user.id,
      },
      orderBy: { createdAt: "desc" },
      include: {
        externalPdf: { select: { fileName: true } },
        cashout: true,
        ratings: true,
        car: {
          select: {
            id: true,
            make: true,
            model: true,
            year: true,
            coverUrl: true,
            marketStatus: true,
          },
        },
        inspectionRequest: {
          select: {
            id: true,
            startAt: true,
            endAt: true,
            status: true,
            quotedPriceCents: true,
            sellerPaymentStatus: true,
            seller: { select: { accountStatus: true } },
          },
        },
      },
    });

    return res.json({ ok: true, reports: reports.map((report) => ({
      ...report,
      cashoutEligible: ["SOLD_PENDING_REMOVAL", "REMOVED_AFTER_SALE"].includes(report.car.marketStatus)
        || report.inspectionRequest.sellerPaymentStatus === "PAID"
        || report.inspectionRequest.seller.accountStatus === "DELETED",
    })) });
  } catch (e: any) {
    console.error(e);
    return res.status(e?.status || 500).json({ error: e?.message || "Errore server" });
  }
});

/**
 * GET /api/inspection-reports/:id
 */
router.get("/:id", async (req, res) => {
  try {
    const { user } = await getMe(req);
    const reportId = Number(req.params.id);
    if (!reportId) return res.status(400).json({ error: "ID report non valido" });

    const report = await prisma.inspectionReport.findFirst({
      where: {
        id: reportId,
        inspectorUserId: user.id,
      },
      include: {
        externalPdf: { select: { fileName: true } },
        cashout: true,
        ratings: { orderBy: { id: "asc" } },
        car: true,
        inspectionRequest: true,
        inspectorUser: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (!report) {
      return res.status(404).json({ error: "Report non trovato" });
    }

    return res.json({ ok: true, report });
  } catch (e: any) {
    console.error(e);
    return res.status(e?.status || 500).json({ error: e?.message || "Errore server" });
  }
});

/**
 * POST /api/inspection-reports
 */
router.post("/", async (req, res) => {
  try {
    const { user, profile } = await getMe(req);

    const {
      inspectionRequestId,
      title,
      overallStatus,
      plate,
      vin,
      km,
      inspectionDate,
      location,
      bodyworkNotes,
      interiorNotes,
      engineNotes,
      mechanicsNotes,
      tiresNotes,
      electronicsNotes,
      testDriveNotes,
      defectsFound,
      finalOpinion,
      valuationOpinion,
      estimatedValue,
      ratings,
    } = req.body ?? {};

    const inspectionRequestIdNum = Number(inspectionRequestId);
    if (!inspectionRequestIdNum) {
      return res.status(400).json({ error: "inspectionRequestId obbligatorio" });
    }

    const inspection = await confirmedAppointment(inspectionRequestIdNum, profile.id, user.id);

    if (!Array.isArray(ratings)) {
      return res.status(400).json({ error: "Compila i punti della perizia visuale" });
    }

    const normalizedRatings = ratings.map((rating: any) => ({
      pointKey: String(rating?.pointKey || "").trim(),
      pointLabel: String(rating?.pointLabel || "").trim(),
      category: String(rating?.category || "").trim().toUpperCase(),
      score: Number(rating?.score),
      note:
        typeof rating?.note === "string" && rating.note.trim()
          ? rating.note.trim()
          : null,
    }));

    const keys = new Set(normalizedRatings.map((rating: any) => rating.pointKey));
    const missingPoints = REQUIRED_INSPECTION_POINTS.filter(
      (point) => !keys.has(point.pointKey)
    );
    if (missingPoints.length > 0) {
      return res.status(400).json({
        error: `Completa tutti i punti della perizia: ne mancano ${missingPoints.length}.`,
      });
    }

    for (const rating of normalizedRatings) {
      const expected = REQUIRED_INSPECTION_POINTS.find(
        (point) => point.pointKey === rating.pointKey
      );
      if (!expected || expected.category !== rating.category) {
        return res.status(400).json({
          error: `Punto perizia non valido: ${rating.pointKey || "sconosciuto"}`,
        });
      }
      if (
        !rating.pointLabel ||
        !Number.isInteger(rating.score) ||
        rating.score < 1 ||
        rating.score > 5
      ) {
        return res.status(400).json({
          error: `Valutazione non valida per ${rating.pointLabel || rating.pointKey}`,
        });
      }
      if (rating.note && rating.note.length > 1500) {
        return res.status(400).json({
          error: `Nota troppo lunga per ${rating.pointLabel}`,
        });
      }
    }

    if (!String(finalOpinion || "").trim()) {
      return res.status(400).json({ error: "Il parere finale è obbligatorio" });
    }

    const created = await completeReport(inspection, user.id, {
      title: title ?? null,
      overallStatus: overallStatus ?? null,
      plate: plate ?? null,
      vin: vin ?? null,
      km: km != null && km !== "" ? Number(km) : null,
      inspectionDate: inspectionDate ? new Date(inspectionDate) : new Date(),
      location: location ?? null,
      bodyworkNotes: bodyworkNotes ?? null,
      interiorNotes: interiorNotes ?? null,
      engineNotes: engineNotes ?? null,
      mechanicsNotes: mechanicsNotes ?? null,
      tiresNotes: tiresNotes ?? null,
      electronicsNotes: electronicsNotes ?? null,
      testDriveNotes: testDriveNotes ?? null,
      defectsFound: defectsFound ?? null,
      finalOpinion: String(finalOpinion).trim(),
      valuationOpinion: valuationOpinion
        ? String(valuationOpinion).trim()
        : null,
      estimatedValue:
        estimatedValue != null && estimatedValue !== ""
          ? Number(estimatedValue)
          : null,
      ratings: {
        create: normalizedRatings.map((rating: any) => ({
          pointKey: rating.pointKey,
          pointLabel: rating.pointLabel,
          category: rating.category,
          score: rating.score,
          note: rating.note,
        })),
      },
    });

    return res.status(201).json({ ok: true, report: created });
  } catch (e: any) {
    console.error(e);
    return res.status(e?.status || 500).json({ error: e?.message || "Errore server" });
  }
});

/**
 * GET /api/inspection-reports/:id/pdf
 */
router.get("/:id/pdf", async (req, res) => {
  try {
    const { user } = await getMe(req);
    const reportId = Number(req.params.id);
    if (!reportId) return res.status(400).json({ error: "ID report non valido" });

    const report = await prisma.inspectionReport.findFirst({
      where: {
        id: reportId,
        inspectorUserId: user.id,
      },
      include: {
        externalPdf: { select: { content: true } },
        cashout: true,
        ratings: { orderBy: { id: "asc" } },
        car: true,
        inspectionRequest: true,
        inspectorUser: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (!report) {
      return res.status(404).json({ error: "Report non trovato" });
    }

    const pdf = await buildPdfBuffer(report);

    const safeMake = report.car?.make?.replace(/\s+/g, "-") || "auto";
    const safeModel = report.car?.model?.replace(/\s+/g, "-") || "veicolo";

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="report-${safeMake}-${safeModel}-${report.id}.pdf"`
    );

    return res.send(pdf);
  } catch (e: any) {
    console.error(e);
    return res.status(e?.status || 500).json({ error: e?.message || "Errore server" });
  }
});

/**
 * DELETE /api/inspection-reports/:id
 */
router.delete("/:id", async (req, res) => {
  try {
    const { user } = await getMe(req);
    const reportId = Number(req.params.id);
    if (!reportId) return res.status(400).json({ error: "ID report non valido" });

    const report = await prisma.inspectionReport.findFirst({
      where: {
        id: reportId,
        inspectorUserId: user.id,
      },
      include: {
        cashout: true,
      },
    });

    if (!report) {
      return res.status(404).json({ error: "Report non trovato" });
    }

    if (report.cashout) {
      return res.status(409).json({
        error: "Non puoi eliminare un report con cashout già richiesto",
      });
    }

    await prisma.$transaction(async (tx) => {
      const deleted = await tx.inspectionReport.deleteMany({
        where: { id: report.id, inspectorUserId: user.id, cashout: null },
      });
      if (!deleted.count) throw Object.assign(new Error("Il report è già stato eliminato o ha un cashout."), { status: 409 });

      await tx.inspectionRequest.update({
        where: { id: report.inspectionRequestId },
        data: { status: "CONFIRMED" },
      });

      const latest = await tx.inspectionReport.findFirst({
        where: { carId: report.carId }, orderBy: { createdAt: "desc" }, select: { createdAt: true },
      });
      await tx.car.update({
        where: { id: report.carId },
        data: {
          isPeriziata: Boolean(latest),
          periziaUploadedAt: latest?.createdAt ?? null,
          periziaDocUrl: latest ? `/cars/${report.carId}/perizia/download` : null,
        },
      });
    });

    return res.json({ ok: true });
  } catch (e: any) {
    console.error(e);
    return res.status(e?.status || 500).json({ error: e?.message || "Errore server" });
  }
});

export default router;
