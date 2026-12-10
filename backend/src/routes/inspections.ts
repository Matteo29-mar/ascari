import { Router, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";

const router = Router();
type Db = Prisma.TransactionClient;
type Window = { startAt: Date; endAt: Date };
type Position = { latitude: number; longitude: number };

class BookingError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const romeClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

// Interpreta l'orario dell'officina anche se il server usa UTC.
function appointmentTime(day: string, time: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new BookingError(400, "Giorno o orario non valido.");
  }
  const wall = day + "T" + time;
  const target = Date.parse(wall + ":00Z");
  if (!Number.isFinite(target)) throw new BookingError(400, "Data non valida.");
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(romeClock.formatToParts(guess).map(part => [part.type, part.value]));
    const local = `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
    if (local === wall) return new Date(guess);
    guess += target - Date.parse(local + ":00Z");
  }
  throw new BookingError(400, "Questa data o ora non esiste nel calendario italiano.");
}

function requestedWindow(body: Request["body"]): Window {
  const startAt = appointmentTime(body.requestedDate, body.startTime);
  const endAt = appointmentTime(body.requestedDate, body.endTime);
  if (endAt <= startAt) throw new BookingError(400, "L’ora di fine deve seguire quella di inizio.");
  if (startAt <= new Date()) throw new BookingError(400, "Scegli una fascia oraria futura.");
  return { startAt, endAt };
}

function distanceKm(a: Position, b: Position) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad)
    * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const bookingSelect = {
  id: true, inspectorSlotId: true, startAt: true, endAt: true, status: true,
  quotedPriceCents: true, quotedPriceDescription: true,
  inspector: { select: { id: true, workshopName: true } },
} as const;

async function sellerCar(db: Db, clerkId: string, id: number) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new BookingError(400, "Auto non valida.");
  const car = await db.car.findUnique({
    where: { id },
    select: { id: true, ownerId: true, owner: { select: { clerkId: true } },
      isPeriziata: true, latitude: true, longitude: true },
  });
  if (!car) throw new BookingError(404, "Auto non trovata.");
  if (car.owner.clerkId !== clerkId) throw new BookingError(403, "Solo il proprietario può richiedere la perizia.");
  if (car.isPeriziata) throw new BookingError(409, "L’auto risulta già periziata.");
  return car;
}

type SellerCar = Awaited<ReturnType<typeof sellerCar>>;

function activeBooking(db: Db, carId: number) {
  return db.inspectionRequest.findFirst({
    where: { carId, status: { in: ["PENDING", "ASSIGNED", "SEEN", "CONFIRMED"] } },
    orderBy: { createdAt: "desc" },
    select: bookingSelect,
  });
}

async function availableOptions(db: Db, car: SellerCar, window: Window) {
  if (car.latitude == null || car.longitude == null) {
    throw new BookingError(422, "L’indirizzo dell’auto non è localizzato. Verificalo nella scheda auto.");
  }
  const position = { latitude: car.latitude, longitude: car.longitude };
  const profiles = await db.inspectorProfile.findMany({
    where: { userId: { not: car.ownerId }, latitude: { not: null }, longitude: { not: null } },
    select: {
      id: true, workshopName: true, city: true, latitude: true, longitude: true, radiusKm: true,
      inspectionPriceCents: true, priceDescription: true,
      slots: {
        where: { isAvailable: true, startAt: { lte: window.startAt }, endAt: { gte: window.endAt } },
        select: { id: true, startAt: true, endAt: true }, orderBy: { id: "asc" }, take: 1,
      },
      requests: {
        where: { status: { notIn: ["CANCELLED", "DONE"] }, startAt: { lt: window.endAt }, endAt: { gt: window.startAt } },
        select: { id: true }, take: 1,
      },
    },
  });
  let covered = false;
  const options = profiles.flatMap(profile => {
    if (profile.latitude == null || profile.longitude == null) return [];
    const distance = distanceKm(position, { latitude: profile.latitude, longitude: profile.longitude });
    if (distance > profile.radiusKm) return [];
    covered = true;
    const slot = profile.slots[0];
    if (!slot || profile.requests.length) return [];
    return [{
      inspectorId: profile.id, workshopName: profile.workshopName, city: profile.city,
      distanceKm: distance, priceCents: profile.inspectionPriceCents, description: profile.priceDescription,
      slotId: slot.id, slotStart: slot.startAt, slotEnd: slot.endAt,
    }];
  }).sort((a, b) => a.distanceKm - b.distanceKm || a.inspectorId.localeCompare(b.inspectorId)).slice(0, 2);
  return { options, covered };
}

function fail(res: Response, error: unknown) {
  if (error instanceof BookingError) return res.status(error.status).json({ error: error.message });
  if ((error as { code?: string })?.code === "P2034") {
    return res.status(409).json({ error: "La disponibilità è cambiata. Ripeti la ricerca." });
  }
  console.error("Prenotazione perizia:", error);
  return res.status(500).json({ error: "Impossibile completare la richiesta di perizia." });
}

router.post("/options", async (req, res) => {
  try {
    const { userId } = getAuth(req);
    if (!userId) throw new BookingError(401, "Non autenticato.");
    const body = req.body ?? {};
    const car = await sellerCar(prisma, userId, Number(body.carId));
    const existing = await activeBooking(prisma, car.id);
    if (existing) return res.json({ options: [], existing });
    const window = requestedWindow(body);
    const { options, covered } = await availableOptions(prisma, car, window);
    const message = covered
      ? "Le officine in zona non sono disponibili per tutta la fascia richiesta. Prova un altro giorno o orario."
      : "Nessuna officina copre l’indirizzo dell’auto con il proprio raggio operativo.";
    return res.json({
      options: options.map(({ slotStart, slotEnd, ...option }) => option),
      message: options.length ? null : message,
    });
  } catch (error) { return fail(res, error); }
});

router.post("/request", async (req, res) => {
  try {
    const { userId } = getAuth(req);
    if (!userId) throw new BookingError(401, "Non autenticato.");
    const body = req.body ?? {};
    if (!Number.isInteger(body.slotId) || typeof body.inspectorId !== "string"
      || !Number.isInteger(body.priceCents) || typeof body.description !== "string") {
      throw new BookingError(400, "Cerca le disponibilità e scegli un’officina prima di inviare la richiesta.");
    }
    const window = requestedWindow(body);
    const request = await prisma.$transaction(async (tx) => {
      const car = await sellerCar(tx, userId, Number(body.carId));
      const existing = await activeBooking(tx, car.id);
      if (existing) {
        if (existing.inspectorSlotId === body.slotId && existing.inspector.id === body.inspectorId
          && +existing.startAt === +window.startAt && +existing.endAt === +window.endAt
          && existing.quotedPriceCents === body.priceCents && existing.quotedPriceDescription === body.description) return existing;
        throw new BookingError(409, "Esiste già una richiesta per quest’auto. Ripeti la ricerca per vederla.");
      }
      const { options } = await availableOptions(tx, car, window);
      const choice = options.find(o => o.inspectorId === body.inspectorId && o.slotId === body.slotId);
      if (!choice || choice.priceCents !== body.priceCents || choice.description !== body.description) {
        throw new BookingError(409, "La disponibilità o la tariffa è cambiata. Ripeti la ricerca e scegli di nuovo.");
      }
      const claimed = await tx.inspectorSlot.updateMany({
        where: { id: choice.slotId, inspectorId: choice.inspectorId, isAvailable: true,
          startAt: choice.slotStart, endAt: choice.slotEnd },
        data: { ...window, isAvailable: false },
      });
      if (!claimed.count) throw new BookingError(409, "Fascia appena prenotata. Ripeti la ricerca.");
      const free = [
        { startAt: choice.slotStart, endAt: window.startAt },
        { startAt: window.endAt, endAt: choice.slotEnd },
      ].filter(part => part.startAt < part.endAt);
      if (free.length) await tx.inspectorSlot.createMany({
        data: free.map(part => ({ ...part, inspectorId: choice.inspectorId, isAvailable: true })),
      });
      const created = await tx.inspectionRequest.create({
        data: {
          carId: car.id, sellerId: car.ownerId, inspectorId: choice.inspectorId,
          inspectorSlotId: choice.slotId, ...window, status: "ASSIGNED", matchType: "RADIUS",
          quotedPriceCents: choice.priceCents, quotedPriceDescription: choice.description,
        },
        select: bookingSelect,
      });
      await tx.car.update({ where: { id: car.id }, data: { inspectionFeeEur: Math.round(choice.priceCents / 100) } });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return res.json({ ok: true, match: true, request, inspector: request.inspector });
  } catch (error) { return fail(res, error); }
});

export default router;
