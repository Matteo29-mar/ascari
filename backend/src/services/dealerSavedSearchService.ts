import { prisma } from "../prisma";
import { sendDealerSavedSearchEmail } from "../lib/email/sendDealerSavedSearchEmail";

export const PREMIUM_DEALER_PLAN = "ADVANCED" as const;
const ACTIVE_SUBSCRIPTION_STATUSES = ["ACTIVE", "TRIALING", "PAST_DUE"] as const;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const toRad = (n: number) => (n * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function exactInsensitive(values: string[], field: string) {
  return values.length
    ? { OR: values.map((value) => ({ [field]: { equals: value, mode: "insensitive" } })) }
    : null;
}

export function buildSavedSearchCarWhere(search: any, dealer: any) {
  const filters: any[] = [
    {
      marketStatus: "AVAILABLE",
      visuallyRemovedAt: null,
      soldAt: null,
      dealerPlanSuspended: false,
      paymentStatus: { not: "SOLD" },
      latitude: { not: null },
      longitude: { not: null },
      owner: { dealerProfile: { is: null } },
    },
  ];

  const brand = exactInsensitive(search.brands || [], "make");
  const model = exactInsensitive(search.models || [], "model");
  const fuel = exactInsensitive(search.fuelTypes || [], "fuelType");
  const transmission = exactInsensitive(search.transmissions || [], "transmission");
  if (brand) filters.push(brand);
  if (model) filters.push(model);
  if (fuel) filters.push(fuel);
  if (transmission) filters.push(transmission);

  if (search.yearMin != null || search.yearMax != null) {
    filters.push({ year: { ...(search.yearMin != null ? { gte: search.yearMin } : {}), ...(search.yearMax != null ? { lte: search.yearMax } : {}) } });
  }
  if (search.mileageMin != null || search.mileageMax != null) {
    filters.push({ mileageKm: { ...(search.mileageMin != null ? { gte: search.mileageMin } : {}), ...(search.mileageMax != null ? { lte: search.mileageMax } : {}) } });
  }
  if (search.horsepowerMin != null || search.horsepowerMax != null) {
    filters.push({ horsepower: { ...(search.horsepowerMin != null ? { gte: search.horsepowerMin } : {}), ...(search.horsepowerMax != null ? { lte: search.horsepowerMax } : {}) } });
  }

  if (search.priceMin != null) {
    filters.push({
      OR: ["priceEur", "offerPrice1", "offerPrice2", "offerPrice3"].map((field) => ({ [field]: { gte: search.priceMin } })),
    });
  }
  if (search.priceMax != null) {
    filters.push({
      OR: ["priceEur", "offerPrice1", "offerPrice2", "offerPrice3"].map((field) => ({ [field]: { lte: search.priceMax } })),
    });
  }

  const radiusKm = Math.max(1, Number(search.radiusKm || 70));
  const lat = Number(dealer.latitude);
  const lon = Number(dealer.longitude);
  const maxLatDelta = radiusKm / 111;
  const cos = Math.cos((lat * Math.PI) / 180);
  const maxLonDelta = radiusKm / (111 * Math.max(Math.abs(cos), 0.01));

  filters.push({ latitude: { gte: lat - maxLatDelta, lte: lat + maxLatDelta } });
  filters.push({ longitude: { gte: lon - maxLonDelta, lte: lon + maxLonDelta } });

  return { AND: filters };
}

export async function findSavedSearchCars(search: any, dealer: any) {
  if (!Number.isFinite(Number(dealer.latitude)) || !Number.isFinite(Number(dealer.longitude))) {
    return [];
  }

  const candidates = await prisma.car.findMany({
    where: buildSavedSearchCarWhere(search, dealer) as any,
    include: {
      owner: { select: { clerkId: true, dealerProfile: { select: { id: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  const centerLat = Number(dealer.latitude);
  const centerLon = Number(dealer.longitude);
  const radiusKm = Number(search.radiusKm || 70);

  return candidates
    .filter((car: any) => singleCarMatches(search, dealer, car))
    .map((car: any) => ({
      ...car,
      distanceKm: haversineKm(centerLat, centerLon, Number(car.latitude), Number(car.longitude)),
    }))
    .filter((car: any) => car.distanceKm <= radiusKm)
    .sort((a: any, b: any) => a.distanceKm - b.distanceKm);
}

function singleCarMatches(search: any, dealer: any, car: any) {
  if (car.owner?.dealerProfile) return false;
  if (car.marketStatus !== "AVAILABLE" || car.paymentStatus === "SOLD" || car.soldAt || car.visuallyRemovedAt || car.dealerPlanSuspended) return false;
  if (car.latitude == null || car.longitude == null || dealer.latitude == null || dealer.longitude == null) return false;

  const containsInsensitive = (values: string[], actual: any) =>
    !values?.length || values.some((value) => value.toLowerCase() === String(actual || "").toLowerCase());

  if (!containsInsensitive(search.brands, car.make)) return false;
  if (!containsInsensitive(search.models, car.model)) return false;
  if (!containsInsensitive(search.fuelTypes, car.fuelType)) return false;
  if (!containsInsensitive(search.transmissions, car.transmission)) return false;
  if (search.yearMin != null && Number(car.year) < search.yearMin) return false;
  if (search.yearMax != null && Number(car.year) > search.yearMax) return false;
  if (search.mileageMin != null && (car.mileageKm == null || Number(car.mileageKm) < search.mileageMin)) return false;
  if (search.mileageMax != null && (car.mileageKm == null || Number(car.mileageKm) > search.mileageMax)) return false;
  if (search.horsepowerMin != null && (car.horsepower == null || Number(car.horsepower) < search.horsepowerMin)) return false;
  if (search.horsepowerMax != null && (car.horsepower == null || Number(car.horsepower) > search.horsepowerMax)) return false;

  const prices = [car.priceEur, car.offerPrice1, car.offerPrice2, car.offerPrice3]
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  if (search.priceMin != null || search.priceMax != null) {
    const hasPriceInRange = prices.some((price) =>
      (search.priceMin == null || price >= search.priceMin) &&
      (search.priceMax == null || price <= search.priceMax)
    );
    if (!hasPriceInRange) return false;
  }

  return haversineKm(Number(dealer.latitude), Number(dealer.longitude), Number(car.latitude), Number(car.longitude)) <= Number(search.radiusKm || 70);
}

export async function notifyPremiumDealersForCar(carId: number) {
  const car = await prisma.car.findUnique({
    where: { id: carId },
    include: { owner: { select: { dealerProfile: { select: { id: true } } } } },
  });
  if (!car || car.owner?.dealerProfile) return;

  const searches = await prisma.dealerSavedSearch.findMany({
    where: {
      notificationsEnabled: true,
      dealerProfile: {
        latitude: { not: null },
        longitude: { not: null },
        subscription: {
          is: {
            plan: PREMIUM_DEALER_PLAN,
            status: { in: [...ACTIVE_SUBSCRIPTION_STATUSES] as any },
          },
        },
      },
    },
    include: {
      dealerProfile: {
        include: { user: { select: { email: true, name: true } } },
      },
    },
  });

  for (const search of searches as any[]) {
    const dealer = search.dealerProfile;
    if (!singleCarMatches(search, dealer, car)) continue;

    const match = await prisma.dealerSavedSearchMatch.upsert({
      where: { savedSearchId_carId: { savedSearchId: search.id, carId } },
      create: { savedSearchId: search.id, carId },
      update: {},
    });
    if (match.emailedAt) continue;

    try {
      const distanceKm = haversineKm(Number(dealer.latitude), Number(dealer.longitude), Number(car.latitude), Number(car.longitude));
      const result = await sendDealerSavedSearchEmail({
        recipientEmail: dealer.email || dealer.user.email,
        recipientName: dealer.dealerName || dealer.user.name,
        savedSearchId: search.id,
        savedSearchName: search.name,
        radiusKm: search.radiusKm,
        car: car as any,
        distanceKm,
      });

      if (!result.skipped) {
        await prisma.dealerSavedSearchMatch.update({
          where: { id: match.id },
          data: { emailedAt: new Date() },
        });
      }
    } catch (error) {
      console.error(`[DEALER SAVED SEARCH] Email fallita search=${search.id} car=${carId}`, error);
    }
  }
}
