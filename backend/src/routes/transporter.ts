import { Router } from "express";
import crypto from "crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getAuth } from "@clerk/express";
import { prisma } from "../prisma";
import { ensureUserInDb } from "../lib/authUser";
import { geocodeAddress } from "../lib/geocode";
import { stripe } from "../lib/stripe";

const router = Router();
const DEFAULT_TRANSPORT_FEE_EUR = 150;
const awsRegion = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || "eu-west-1";
const bucket = process.env.ASCARI_CAR_IMAGES_BUCKET || "";
// Bucket privato dedicato: non usare il bucket pubblico delle immagini auto.
const documentBucket = process.env.ASCARI_TRANSPORT_DOCUMENTS_BUCKET || "";
const s3 = new S3Client({ region: awsRegion });

async function requireMe(req: any) {
  const { userId } = getAuth(req);
  if (!userId) {
    const e: any = new Error("Not authenticated"); e.status = 401; throw e;
  }
  return ensureUserInDb(userId);
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function dayBounds(date: Date) {
  const start = new Date(date); start.setHours(0,0,0,0);
  const end = new Date(date); end.setHours(23,59,59,999);
  return { start, end };
}

async function getTransportFeeEur() {
  const row = await prisma.platformSetting.findUnique({ where: { key: "TRANSPORT_FEE_EUR" } });
  const n = Number(row?.value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : DEFAULT_TRANSPORT_FEE_EUR;
}

router.get("/config", async (_req, res) => {
  res.json({ ok: true, transportFeeEur: await getTransportFeeEur() });
});

router.post("/register", async (req, res) => {
  try {
    const me = await requireMe(req);
    const { businessName, address, city, email, phone, radiusKm } = req.body || {};
    if (!businessName || !address || !city || !email || !phone) return res.status(400).json({ error: "Compila tutti i campi obbligatori" });
    const geo = await geocodeAddress(address, city);
    const profile = await prisma.transporterProfile.upsert({
      where: { userId: me.id },
      create: { userId: me.id, businessName, address, city, email, phone, radiusKm: Number(radiusKm) || 70, latitude: geo?.lat ?? null, longitude: geo?.lng ?? null },
      update: { businessName, address, city, email, phone, radiusKm: Number(radiusKm) || 70, latitude: geo?.lat ?? null, longitude: geo?.lng ?? null },
    });
    res.json({ ok: true, transporterProfile: profile });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore registrazione trasportatore" }); }
});

router.get("/me", async (req, res) => {
  try {
    const me = await requireMe(req);
    const profile = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    res.json({ ok: true, transporterProfile: profile });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore profilo" }); }
});

router.put("/me", async (req, res) => {
  try {
    const me = await requireMe(req);
    const current = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    if (!current) return res.status(404).json({ error: "Profilo trasportatore non trovato" });
    const body = req.body || {};
    let latitude = current.latitude, longitude = current.longitude;
    if (body.address !== undefined || body.city !== undefined) {
      const geo = await geocodeAddress(body.address ?? current.address, body.city ?? current.city);
      latitude = geo?.lat ?? latitude; longitude = geo?.lng ?? longitude;
    }
    const profile = await prisma.transporterProfile.update({ where: { id: current.id }, data: {
      businessName: body.businessName ?? current.businessName, address: body.address ?? current.address,
      city: body.city ?? current.city, email: body.email ?? current.email, phone: body.phone ?? current.phone,
      radiusKm: Number(body.radiusKm ?? current.radiusKm), workStartMin: Number(body.workStartMin ?? current.workStartMin),
      workEndMin: Number(body.workEndMin ?? current.workEndMin), isActive: body.isActive ?? current.isActive,
      latitude, longitude,
    }});
    res.json({ ok: true, transporterProfile: profile });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore salvataggio profilo" }); }
});

router.get("/slots", async (req, res) => {
  try {
    const me = await requireMe(req); const p = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    if (!p) return res.status(404).json({ error: "Profilo trasportatore non trovato" });
    const slots = await prisma.transporterSlot.findMany({ where: { transporterId: p.id }, orderBy: { startAt: "asc" } });
    res.json({ ok: true, slots });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore slot" }); }
});

// Disponibilità orarie; la creazione multipla è atomica (o tutte o nessuna).
router.post("/slots/bulk", async (req, res) => {
  try {
    const me = await requireMe(req);
    const p = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    if (!p) return res.status(404).json({ error: "Profilo trasportatore non trovato" });
    const incoming: any[] = req.body?.slots;
    if (!Array.isArray(incoming) || !incoming.length || incoming.length > 31) return res.status(400).json({ error: "Seleziona da 1 a 31 giornate" });
    const parsed = incoming.map(v => ({ startAt: new Date(v?.startAt), endAt: new Date(v?.endAt) }));
    for (const slot of parsed) {
      if (!Number.isFinite(slot.startAt.getTime()) || !Number.isFinite(slot.endAt.getTime()) ||
          slot.endAt <= slot.startAt || slot.endAt.getTime() - slot.startAt.getTime() > 24 * 3600_000 ||
          slot.startAt < new Date()) return res.status(400).json({ error: "Intervallo non valido o nel passato (massimo 24 ore per giorno)" });
    }
    const ordered = [...parsed].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
    if (ordered.some((v, i) => i > 0 && v.startAt < ordered[i - 1].endAt)) return res.status(409).json({ error: "Gli intervalli selezionati si sovrappongono" });
    const result = await prisma.$transaction(async tx => {
      const previous = await tx.transporterSlot.findMany({ where: {
        transporterId: p.id, isAvailable: true,
        startAt: { lt: ordered[ordered.length - 1].endAt }, endAt: { gt: ordered[0].startAt },
      } });
      if (ordered.some(v => previous.some(x => x.startAt < v.endAt && x.endAt > v.startAt))) {
        throw Object.assign(new Error("Hai già disponibilità in una delle fasce selezionate"), { status: 409 });
      }
      return tx.transporterSlot.createMany({ data: ordered.map(v => ({ transporterId: p.id, ...v })) });
    });
    res.json({ ok: true, count: result.count });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore disponibilità" }); }
});

router.post("/slots", async (req, res) => {
  // Compatibilità con i vecchi client: usa le stesse validazioni del bulk.
  try {
    const me = await requireMe(req);
    const p = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    if (!p) return res.status(404).json({ error: "Profilo trasportatore non trovato" });
    const startAt = new Date(req.body?.startAt), endAt = new Date(req.body?.endAt);
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || endAt <= startAt ||
        endAt.getTime() - startAt.getTime() > 24 * 3600_000 || startAt < new Date()) return res.status(400).json({ error: "Intervallo non valido" });
    const overlap = await prisma.transporterSlot.findFirst({ where: { transporterId: p.id, isAvailable: true, startAt: { lt: endAt }, endAt: { gt: startAt } } });
    if (overlap) return res.status(409).json({ error: "Disponibilità sovrapposta a uno slot esistente" });
    const slot = await prisma.transporterSlot.create({ data: { transporterId: p.id, startAt, endAt } });
    res.json({ ok: true, slot });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore creazione slot" }); }
});

router.delete("/slots/:id", async (req, res) => {
  try {
    const me = await requireMe(req);
    const p = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    if (!p) return res.status(404).json({ error: "Profilo trasportatore non trovato" });
    const id = Number(req.params.id), slot = await prisma.transporterSlot.findUnique({ where: { id } });
    if (!slot || slot.transporterId !== p.id) return res.status(404).json({ error: "Slot non trovato" });
    const booked = await prisma.transportRequest.findFirst({ where: {
      transporterId: p.id, status: { in: ["ACCEPTED", "IN_PROGRESS", "DELIVERED"] },
      scheduledAt: { gte: slot.startAt, lt: slot.endAt },
    } });
    if (booked) return res.status(409).json({ error: "Impossibile rimuovere lo slot: contiene un trasporto accettato" });
    await prisma.transporterSlot.delete({ where: { id } });
    res.json({ ok: true });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore eliminazione slot" }); }
});

router.post("/sales/:carId/book", async (req, res) => {
  try {
    const me = await requireMe(req); const carId = Number(req.params.carId);
    const payment = await prisma.payment.findFirst({ where: { carId, sellerId: me.id, status: "SUCCEEDED", transportFeeEur: { gt: 0 } }, orderBy: { paidAt: "desc" } });
    if (!payment) return res.status(400).json({ error: "Il trasporto può essere prenotato solo dal venditore dopo un pagamento completato con trasporto incluso" });
    const existing = await prisma.transportRequest.findUnique({ where: { paymentId: payment.id } });
    if (existing) return res.status(409).json({ error: "Trasporto già prenotato", request: existing });
    const pickupAddress = String(req.body?.pickupAddress || "").trim(); const deliveryAddress = String(req.body?.deliveryAddress || "").trim();
    const scheduledAt = new Date(req.body?.scheduledAt);
    if (!pickupAddress || !deliveryAddress || !Number.isFinite(scheduledAt.getTime())) return res.status(400).json({ error: "Indirizzi e data sono obbligatori" });
    // Le coordinate derivano dalla selezione Mapbox; la geocodifica server rimane
    // disponibile per i client precedenti che inviano soltanto l'indirizzo.
    function selectedPoint(prefix: "pickup" | "delivery") {
      const lat = req.body?.[`${prefix}Lat`], lng = req.body?.[`${prefix}Lng`];
      if (lat == null && lng == null) return null;
      if (typeof lat !== "number" || typeof lng !== "number" ||
          !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw Object.assign(new Error("Coordinate indirizzo non valide"), { status: 400 });
      }
      return { lat, lng };
    }
    const selectedPickup = selectedPoint("pickup"), selectedDelivery = selectedPoint("delivery");
    const [pickup, delivery] = await Promise.all([
      selectedPickup || geocodeAddress(pickupAddress), selectedDelivery || geocodeAddress(deliveryAddress),
    ]);
    if (!pickup || !delivery) return res.status(400).json({ error: "Impossibile geocodificare uno degli indirizzi" });
    const bounds = dayBounds(scheduledAt);
    const profiles = await prisma.transporterProfile.findMany({ where: { isActive: true, latitude: { not: null }, longitude: { not: null }, slots: { some: { isAvailable: true, startAt: { lte: bounds.end }, endAt: { gte: bounds.start } } } } });
    const matches = profiles.map(p => ({ p, a: haversineKm(p.latitude!, p.longitude!, pickup.lat, pickup.lng), b: haversineKm(p.latitude!, p.longitude!, delivery.lat, delivery.lng) })).filter(x => x.a <= x.p.radiusKm && x.b <= x.p.radiusKm).sort((x,y) => Math.max(x.a,x.b)-Math.max(y.a,y.b));
    const request = await prisma.transportRequest.create({ data: {
      carId, paymentId: payment.id, sellerId: payment.sellerId, buyerId: payment.buyerId, requestedById: me.id,
      pickupAddress, pickupLat: pickup.lat, pickupLng: pickup.lng,
      deliveryAddress, deliveryLat: delivery.lat, deliveryLng: delivery.lng,
      scheduledAt, feeEur: payment.transportFeeEur || await getTransportFeeEur(), status: "MATCHING",
      candidates: { create: matches.map(x => ({ transporterId: x.p.id, pickupDistanceKm: x.a, deliveryDistanceKm: x.b })) },
    }, include: { candidates: true } });
    res.json({ ok: true, request, matchedTransporters: matches.length });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore prenotazione trasporto" }); }
});

router.get("/requests", async (req, res) => {
  try {
    const me = await requireMe(req); const p = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    if (!p) return res.status(404).json({ error: "Profilo trasportatore non trovato" });
    const candidates = await prisma.transportCandidate.findMany({ where: { transporterId: p.id, status: { in: ["PENDING", "ACCEPTED"] } }, include: { request: { include: { car: { select: { id:true, make:true, model:true, year:true, coverUrl:true } }, seller: { select: { id:true,name:true,email:true } }, buyer: { select: { id:true,name:true,email:true } }, chat: true, cashout: { select: { id: true, status: true, stripeTransferId: true, paidAt: true } } } } }, orderBy: { createdAt: "desc" } });
    res.json({ ok: true, requests: candidates.map(c => ({ ...c.request, candidateStatus: c.status, candidateId: c.id, pickupDistanceKm: c.pickupDistanceKm, deliveryDistanceKm: c.deliveryDistanceKm })) });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore richieste" }); }
});

router.post("/requests/:id/accept", async (req, res) => {
  try {
    const me = await requireMe(req); const p = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    if (!p) return res.status(404).json({ error: "Profilo trasportatore non trovato" });
    const requestId = Number(req.params.id);
    const result = await prisma.$transaction(async tx => {
      const candidate = await tx.transportCandidate.findUnique({ where: { requestId_transporterId: { requestId, transporterId: p.id } } });
      const request = await tx.transportRequest.findUnique({ where: { id: requestId } });
      if (!candidate || candidate.status !== "PENDING" || !request || request.transporterId) throw Object.assign(new Error("Richiesta non più disponibile"), { status: 409 });
      await tx.transportRequest.update({ where: { id: requestId }, data: { transporterId: p.id, status: "ACCEPTED", acceptedAt: new Date() } });
      await tx.transportCandidate.update({ where: { id: candidate.id }, data: { status: "ACCEPTED" } });
      await tx.transportCandidate.updateMany({ where: { requestId, id: { not: candidate.id } }, data: { status: "EXPIRED" } });
      const chat = await tx.chat.create({ data: { buyerId: me.id, sellerId: request.requestedById, transportRequestId: request.id } });
      return chat;
    });
    res.json({ ok: true, chatId: result.id });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore accettazione trasporto" }); }
});

router.post("/requests/:id/decline", async (req, res) => {
  try { const me=await requireMe(req); const p=await prisma.transporterProfile.findUnique({where:{userId:me.id}}); if(!p) return res.status(404).json({error:"Profilo trasportatore non trovato"}); await prisma.transportCandidate.update({where:{requestId_transporterId:{requestId:Number(req.params.id),transporterId:p.id}},data:{status:"DECLINED"}}); res.json({ok:true}); }
  catch(e:any){res.status(e?.status||500).json({error:e?.message||"Errore rifiuto"});}
});

router.post("/requests/:id/status", async (req, res) => {
  try { const me=await requireMe(req); const p=await prisma.transporterProfile.findUnique({where:{userId:me.id}}); const id=Number(req.params.id); const request=await prisma.transportRequest.findUnique({where:{id}}); if(!p||!request||request.transporterId!==p.id) return res.status(403).json({error:"Non autorizzato"}); const status=String(req.body?.status||""); const allowed:any={IN_PROGRESS:{pickedUpAt:new Date()},DELIVERED:{deliveredAt:new Date()},COMPLETED:{completedAt:new Date()}}; const previous:Record<string,string>={IN_PROGRESS:"ACCEPTED",DELIVERED:"IN_PROGRESS",COMPLETED:"DELIVERED"}; if(!allowed[status]) return res.status(400).json({error:"Stato non valido"}); if(request.status===status) return res.json({ok:true,request}); if(request.status!==previous[status]) return res.status(409).json({error:"Completa prima la fase precedente del trasporto"}); const result=await prisma.transportRequest.updateMany({where:{id,status:previous[status] as any},data:{status:status as any,...allowed[status]}}); if(!result.count)return res.status(409).json({error:"Il trasporto è stato aggiornato da un'altra sessione"}); const updated=await prisma.transportRequest.findUnique({where:{id}}); res.json({ok:true,request:updated}); }
  catch(e:any){res.status(e?.status||500).json({error:e?.message||"Errore aggiornamento stato"});}
});

router.get("/documents/requests", async (req, res) => {
  try {
    const me = await requireMe(req);
    const requests = await prisma.transportRequest.findMany({
      where: { OR: [{ sellerId: me.id }, { buyerId: me.id }, { transporter: { userId: me.id } }] },
      include: { car: { select: { id: true, make: true, model: true, year: true } },
                 _count: { select: { documents: true } } },
      orderBy: { createdAt: "desc" }, take: 100,
    });
    res.json({ ok: true, requests });
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore lista trasporti" }); }
});

// Download autenticato: il documento non viene esposto tramite URL S3 pubblico.
router.get("/documents/:id/file", async (req, res) => {
  try {
    const me = await requireMe(req);
    const doc = await prisma.transportDocument.findUnique({ where: { id: Number(req.params.id) }, include: { request: { include: { transporter: true } } } });
    if (!doc || (doc.request.sellerId !== me.id && doc.request.buyerId !== me.id && doc.request.transporter?.userId !== me.id)) return res.status(404).json({ error: "Documento non trovato" });
    const url = new URL(doc.url);
    const path = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const marker = `transport/${doc.requestId}/`;
    const offset = path.indexOf(marker);
    const sourceBucket = url.protocol === "s3:" ? url.hostname : bucket; // vecchi documenti dal bucket immagini
    if (offset < 0 || !sourceBucket || ![documentBucket, bucket].includes(sourceBucket)) return res.status(404).json({ error: "Documento non disponibile nello storage" });
    const key = path.slice(offset);
    if (!/^transport\/\d+\/[\w.-]+$/.test(key)) return res.status(400).json({ error: "Chiave documento non valida" });
    const object = await s3.send(new GetObjectCommand({ Bucket: sourceBucket, Key: key }));
    if (!object.Body) return res.status(404).json({ error: "File non trovato" });
    res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(doc.name)}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.end(Buffer.from(await object.Body.transformToByteArray()));
  } catch (e: any) { res.status(e?.status || 500).json({ error: e?.message || "Errore download documento" }); }
});

router.get("/documents", async (req, res) => {
  try { const me=await requireMe(req); const docs=await prisma.transportDocument.findMany({where:{request:{OR:[{sellerId:me.id},{buyerId:me.id},{transporter:{userId:me.id}}]}},include:{request:{include:{car:{select:{id:true,make:true,model:true,year:true}}}}},orderBy:{createdAt:"desc"}}); res.json({ok:true,documents:docs.map(({url, ...doc}) => doc)}); }
  catch(e:any){res.status(e?.status||500).json({error:e?.message||"Errore documenti"});}
});

router.post("/requests/:id/documents", async (req, res) => {
  try {
    const me=await requireMe(req); const requestId=Number(req.params.id); const request=await prisma.transportRequest.findUnique({where:{id:requestId},include:{transporter:true}});
    if(!request || (request.sellerId!==me.id && request.buyerId!==me.id && request.transporter?.userId!==me.id)) return res.status(403).json({error:"Non autorizzato"});
    const dataUrl = String(req.body?.dataUrl || "");
    const name = String(req.body?.name || "documento").replace(/[\r\n]/g, " ").slice(0, 180);
    const type = String(req.body?.type || "OTHER");
    if (!["PICKUP", "DELIVERY", "OTHER"].includes(type)) return res.status(400).json({ error: "Tipo documento non valido" });
    const m = dataUrl.match(/^data:(application\/pdf|image\/jpeg|image\/png|image\/webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return res.status(400).json({ error: "Sono ammessi solo PDF, JPG, PNG e WebP" });
    if (!documentBucket) return res.status(503).json({ error: "Configura ASCARI_TRANSPORT_DOCUMENTS_BUCKET (bucket S3 privato)" });
    const buf = Buffer.from(m[2], "base64");
    if (!buf.length || buf.length > 10 * 1024 * 1024) return res.status(400).json({ error: "File massimo 10 MB" });
    const ext = ({ "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>)[m[1]];
    const key = `transport/${requestId}/${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;
    await s3.send(new PutObjectCommand({ Bucket: documentBucket, Key: key, Body: buf, ContentType: m[1], CacheControl: "private, no-store" }));
    // Riferimento interno, non URL pubblico; il download passa dal backend autenticato.
    const url = `s3://${documentBucket}/${key}`;
    const doc=await prisma.transportDocument.create({data:{requestId,uploadedById:me.id,type:type as any,name,url,mimeType:m[1]}}); res.json({ok:true,document:doc});
  } catch(e:any){res.status(e?.status||500).json({error:e?.message||"Errore upload documento"});}
});

router.get("/cashouts", async (req,res)=>{try{const me=await requireMe(req); const cashouts=await prisma.transporterCashout.findMany({where:{transporterUserId:me.id},include:{request:{include:{car:{select:{id:true,make:true,model:true,year:true,coverUrl:true}}}}},orderBy:{createdAt:"desc"}}); res.json({ok:true,cashouts});}catch(e:any){res.status(e?.status||500).json({error:e?.message||"Errore cashout"});}});

router.post("/requests/:id/cashout", async (req, res) => {
  try {
    const me = await requireMe(req);
    const p = await prisma.transporterProfile.findUnique({ where: { userId: me.id } });
    const request = await prisma.transportRequest.findUnique({ where: { id: Number(req.params.id) } });
    if (!p || !request || request.transporterId !== p.id || request.status !== "COMPLETED") return res.status(400).json({ error: "Trasporto non completato o non autorizzato" });
    if (!me.stripeAccountId || !me.stripePayoutsEnabled) return res.status(400).json({ error: "Completa prima l'onboarding Stripe" });

    // Prenotazione DB PRIMA del trasferimento: unique(requestId) ferma le chiamate concorrenti.
    // Una REQUESTED lasciata da un timeout è da riconciliare su Stripe, non da pagare di nuovo.
    const existing = await prisma.transporterCashout.findUnique({ where: { requestId: request.id } });
    if (existing) return res.json({ ok: true, cashout: existing, alreadyRequested: true });
    let cashout;
    try {
      cashout = await prisma.transporterCashout.create({ data: {
        requestId: request.id, transporterUserId: me.id, amountEur: request.feeEur, status: "REQUESTED",
      } });
    } catch (e: any) {
      if (e?.code === "P2002") {
        const previous = await prisma.transporterCashout.findUnique({ where: { requestId: request.id } });
        return res.json({ ok: true, cashout: previous, alreadyRequested: true });
      }
      throw e;
    }
    try {
      const transfer = await stripe.transfers.create({
        amount: request.feeEur * 100, currency: "eur", destination: me.stripeAccountId,
        metadata: { ascariTransportRequestId: String(request.id), ascariCashoutId: String(cashout.id) },
      }, { idempotencyKey: `ascari-transport-cashout-${request.id}` });
      const paid = await prisma.transporterCashout.update({ where: { id: cashout.id }, data: {
        status: "PAID", stripeTransferId: transfer.id, paidAt: new Date(),
      } });
      return res.json({ ok: true, cashout: paid });
    } catch (e: any) {
      // Stato REQUESTED conservato: una failure di rete può aver creato il transfer.
      // Non permettere retry automatici senza riconciliazione manuale su Stripe.
      return res.status(502).json({ error: "Esito Stripe da verificare. Nessun nuovo tentativo automatico: controlla il resoconto.", cashoutId: cashout.id });
    }
  } catch (e: any) { res.status(e?.statusCode || e?.status || 500).json({ error: e?.message || "Errore cashout trasporto" }); }
});

export default router;
