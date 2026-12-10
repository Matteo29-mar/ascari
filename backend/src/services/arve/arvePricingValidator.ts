import { ArvePricingInput, ArvePricingResult } from "../../types/arvePricing";

function roundToNearest50(value: number): number {
  return Math.max(50, Math.round(value / 50) * 50);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function normalizeAndValidateArveResult(
  input: ArvePricingInput,
  result: ArvePricingResult
): ArvePricingResult {
  const originalPrices = [
    input.originalOfferPrice1,
    input.originalOfferPrice2,
    input.originalOfferPrice3,
  ]
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);

  // A seller's asking price (and the three offer fields) must not cap the ARVE
  // estimate. Use market evidence/model estimate as the sanity anchor first.
  const arveReferenceCandidates = [
    result.marketReferenceMedian,
    result.marketMedian,
    result.democraticPrice,
  ].map(Number).filter((value) => Number.isFinite(value) && value > 0);
  const originalReference =
    arveReferenceCandidates[0] ||
    (originalPrices[Math.floor(originalPrices.length / 2)] || input.priceEur || 1);

  const hardMin = Math.max(500, originalReference * 0.35);
  const hardMax = Math.max(hardMin + 100, originalReference * 2.5);

  let quickSalePrice = roundToNearest50(
    clamp(Number(result.quickSalePrice), hardMin, hardMax)
  );
  let reservePrice = roundToNearest50(
    clamp(Number(result.reservePrice), hardMin, hardMax)
  );
  let democraticPrice = roundToNearest50(
    clamp(Number(result.democraticPrice), hardMin, hardMax)
  );

  const ordered = [quickSalePrice, reservePrice, democraticPrice].sort(
    (a, b) => a - b
  );

  quickSalePrice = ordered[0];
  reservePrice = Math.max(ordered[1], quickSalePrice + 50);
  democraticPrice = Math.max(ordered[2], reservePrice + 50);

  let marketMin = roundToNearest50(
    Number.isFinite(Number(result.marketMin))
      ? Number(result.marketMin)
      : quickSalePrice
  );
  let marketMax = roundToNearest50(
    Number.isFinite(Number(result.marketMax))
      ? Number(result.marketMax)
      : democraticPrice
  );
  let marketMedian = roundToNearest50(
    Number.isFinite(Number(result.marketMedian))
      ? Number(result.marketMedian)
      : democraticPrice
  );

  marketMin = Math.min(marketMin, quickSalePrice);
  marketMax = Math.max(marketMax, democraticPrice);
  marketMedian = clamp(marketMedian, marketMin, marketMax);

  const confidence = clamp(Number(result.confidence) || 0, 0, 1);
  const evidenceLevel = Math.round(
    clamp(Number(result.evidenceLevel) || 1, 1, 4)
  );

  const dealerReference =
    Number(result.dealerReferenceMedian) > 0
      ? Number(result.dealerReferenceMedian)
      : quickSalePrice * 0.86;
  let dealerRaw =
    Number.isFinite(Number(result.dealerPurchasePrice)) &&
    Number(result.dealerPurchasePrice) > 0
      ? Number(result.dealerPurchasePrice)
      : dealerReference;
  // With no dealer comparables, a low-confidence LLM value near the floor is
  // often a malformed estimate (for example €600 on a premium car). In that
  // case use the calibrated dealer discount from the validated quick-sale price.
  if (
    (Number(result.dealerReferenceMatchesCount) || 0) === 0 &&
    clamp(Number(result.dealerConfidence) || 0, 0, 1) < 0.35 &&
    dealerRaw < quickSalePrice * 0.55
  ) {
    dealerRaw = quickSalePrice * 0.86;
  }
  const dealerHardMin = Math.max(250, originalReference * 0.15);
  const dealerHardMax = Math.max(dealerHardMin + 50, quickSalePrice);
  const dealerPurchasePrice = roundToNearest50(
    clamp(dealerRaw, dealerHardMin, dealerHardMax)
  );

  let dealerMarketMin = roundToNearest50(
    Number.isFinite(Number(result.dealerMarketMin))
      ? Number(result.dealerMarketMin)
      : dealerPurchasePrice * 0.9
  );
  let dealerMarketMax = roundToNearest50(
    Number.isFinite(Number(result.dealerMarketMax))
      ? Number(result.dealerMarketMax)
      : dealerPurchasePrice * 1.08
  );
  dealerMarketMin = Math.min(dealerMarketMin, dealerPurchasePrice);
  dealerMarketMax = Math.max(dealerMarketMax, dealerPurchasePrice);
  const dealerConfidence = clamp(Number(result.dealerConfidence) || 0, 0, 1);

  if (
    !Number.isFinite(quickSalePrice) ||
    !Number.isFinite(reservePrice) ||
    !Number.isFinite(democraticPrice) ||
    quickSalePrice <= 0 ||
    reservePrice <= quickSalePrice ||
    democraticPrice <= reservePrice
  ) {
    throw new Error("ARVE ha restituito una struttura prezzi non valida");
  }

  return {
    ...result,
    quickSalePrice,
    reservePrice,
    democraticPrice,
    marketMin,
    marketMax,
    marketMedian,
    confidence,
    evidenceLevel,
    dealerPurchasePrice,
    dealerMarketMin,
    dealerMarketMax,
    dealerConfidence,
    message: String(result.message || "").trim().slice(0, 900),
  };
}
