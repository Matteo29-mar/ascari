import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import {
  ArveComparableItem,
  ArveDealerReferenceItem,
  ArveMarketReferenceItem,
  ArvePricingInput,
  ArvePricingResult,
} from "../../types/arvePricing";
import { summarizeMarketReferences } from "./marketReferenceService";
import { summarizeDealerReferences } from "./dealerReferenceService";

const arveResponseSchema = z.object({
  quickSalePrice: z.number().positive(),
  reservePrice: z.number().positive(),
  democraticPrice: z.number().positive(),
  marketMin: z.number().positive(),
  marketMax: z.number().positive(),
  marketMedian: z.number().positive(),
  recommendation: z.enum(["LOWER", "RAISE", "KEEP"]),
  message: z.string().min(20).max(900),
  confidence: z.number().min(0).max(1),
  evidenceLevel: z.number().int().min(1).max(4),
  dealerPurchasePrice: z.number().positive(),
  dealerMarketMin: z.number().positive(),
  dealerMarketMax: z.number().positive(),
  dealerConfidence: z.number().min(0).max(1),
});

type OpenAiArveParsed = z.infer<typeof arveResponseSchema>;

function compactComparable(item: ArveComparableItem) {
  return {
    carId: item.carId,
    make: item.make,
    model: item.model,
    year: item.year,
    mileageKm: item.mileageKm,
    fuelType: item.fuelType,
    transmission: item.transmission,
    horsepower: item.horsepower,
    city: item.city,
    isPeriziata: item.isPeriziata,
    observedPriceEur: item.observedPriceEur,
    evidenceType: item.evidenceType,
    evidenceWeight: item.evidenceWeight,
    similarityScore: item.similarityScore,
    daysToSell: item.daysToSell,
  };
}

function compactMarketReference(item: ArveMarketReferenceItem) {
  return {
    make: item.make,
    model: item.model,
    trimLevel: item.trimLevel,
    fuelType: item.fuelType,
    referenceYear: item.referenceYear,
    kmMin: item.kmMin,
    kmMax: item.kmMax,
    priceMin: item.priceMin,
    priceMax: item.priceMax,
    quality: item.quality,
    qualityWeight: item.qualityWeight,
    similarityScore: item.similarityScore,
    sourceVersion: item.sourceVersion,
  };
}

function compactDealerReference(item: ArveDealerReferenceItem) {
  return {
    make: item.make,
    model: item.model,
    trimLevel: item.trimLevel,
    fuelType: item.fuelType,
    referenceYear: item.referenceYear,
    kmMin: item.kmMin,
    kmMax: item.kmMax,
    withdrawalMin: item.withdrawalMin,
    withdrawalMax: item.withdrawalMax,
    quality: item.quality,
    qualityWeight: item.qualityWeight,
    similarityScore: item.similarityScore,
    sourceVersion: item.sourceVersion,
  };
}

function buildProductPayload(input: ArvePricingInput) {
  return {
    carId: input.carId,
    title: input.title,
    make: input.make,
    model: input.model,
    year: input.year,
    mileageKm: input.mileageKm,
    fuelType: input.fuelType,
    transmission: input.transmission,
    horsepower: input.horsepower,
    engine: input.engine,
    trimLevel: input.trimLevel,
    color: input.color,
    drivetrain: input.drivetrain,
    city: input.city,
    isPeriziata: input.isPeriziata,
    publishedPriceEur: input.priceEur,
    originalOfferPricesEur: [
      input.originalOfferPrice1,
      input.originalOfferPrice2,
      input.originalOfferPrice3,
    ],
  };
}

function resolveSourceType(
  privateCount: number,
  marketCount: number
): ArvePricingResult["sourceType"] {
  if (privateCount && marketCount) return "OPENAI_HYBRID_DATASET";
  if (marketCount) return "OPENAI_MARKET_REFERENCE";
  if (privateCount) return "OPENAI_PRIVATE_DATASET";
  return "OPENAI_NO_PRIVATE_MATCHES";
}

export async function analyzeWithOpenAI(params: {
  input: ArvePricingInput;
  privateMatches: ArveComparableItem[];
  marketReferences: ArveMarketReferenceItem[];
  dealerReferences: ArveDealerReferenceItem[];
}): Promise<ArvePricingResult> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY non configurata");
  }

  const model = process.env.OPENAI_MODEL?.trim() || "gpt-6-luna";
  const promptVersion = process.env.ARVE_PROMPT_VERSION || "ascari-arve-v3";
  const timeoutMs = Math.max(
    5_000,
    Number(process.env.ARVE_ANALYSIS_TIMEOUT_MS || 25_000)
  );
  const visionEnabled =
    String(process.env.OPENAI_VISION_ENABLED || "true").toLowerCase() !== "false";

  const client = new OpenAI({ apiKey });
  const marketSummary = summarizeMarketReferences(params.marketReferences);
  const dealerSummary = summarizeDealerReferences(params.dealerReferences);

  const content: any[] = [
    {
      type: "input_text",
      text: JSON.stringify(
        {
          currency: "EUR",
          product: buildProductPayload(params.input),
          arveMarketReference: {
            summary: marketSummary,
            items: params.marketReferences.map(compactMarketReference),
          },
          arveDealerReference: {
            summary: dealerSummary,
            items: params.dealerReferences.map(compactDealerReference),
          },
          ascariPrivateDataset: params.privateMatches.map(compactComparable),
          evidencePolicy: {
            realSale: "highest",
            acceptedOffer: "high",
            verifiedExcelReference: "medium-high",
            activeListing: "low",
            modelEstimateExcelReference: "low",
            verifiedDealerReference: "medium-high for dealerPurchasePrice only",
            dealerModelEstimateReference: "low for dealerPurchasePrice only",
            previousArvePrediction: "never treat as real market evidence",
          },
          promptVersion,
        },
        null,
        2
      ),
    },
  ];

  if (
    visionEnabled &&
    params.input.coverUrl &&
    (/^https?:\/\//i.test(params.input.coverUrl) ||
      /^data:image\/(?:jpeg|png|webp);base64,/i.test(params.input.coverUrl))
  ) {
    content.push({
      type: "input_image",
      image_url: params.input.coverUrl,
      detail: "low",
    });
  }

  const response = await client.responses.parse(
    {
      model,
      instructions: [
        "Sei ARVE, Automotive Real Value Engine di Ascari.",
        "Devi stimare tre prezzi retail in euro per un'auto usata: quickSalePrice è il prezzo più basso per vendita rapida; reservePrice è il minimo prudente per il venditore; democraticPrice è il prezzo equilibrato e competitivo.",
        "Devi inoltre stimare dealerPurchasePrice: un unico prezzo di ritiro/acquisto destinato esclusivamente ai concessionari, usando la base ARVE dealer separata.",
        "Usa esclusivamente i dati dell'auto, i riferimenti retail ARVE, i riferimenti dealer ARVE e i comparabili ASCARI forniti. Non dichiarare di aver consultato siti, annunci o database esterni.",
        "Mantieni i due canali separati: arveDealerReference serve soltanto al prezzo dealer e non deve abbassare i tre prezzi retail per privati.",
        "Ordine di affidabilità: vendita reale > offerta realmente accettata > riferimento Excel VERIFIED > riferimento Excel AGGREGATED > annuncio attivo > riferimento Excel MODEL_ESTIMATE > TO_VALIDATE.",
        "Non usare mai una precedente previsione ARVE come prova che quel prezzo sia corretto.",
        "publishedPriceEur è soltanto il prezzo richiesto dal venditore: non è una prova di mercato e non deve diventare il limite minimo o massimo della stima ARVE.",
        "originalOfferPricesEur sono prezzi inseriti o già mostrati nell'annuncio: non usarli come comparabili né come ancora per la nuova valutazione.",
        "Se il foglio contiene una combinazione alimentazione/modello poco credibile o marcata TO_VALIDATE/MODEL_ESTIMATE, abbassa il peso e la confidence.",
        "Correggi mentalmente le differenze di anno, chilometri, alimentazione, cambio, potenza, allestimento, città e presenza di perizia.",
        "Se i prezzi inseriti dall'utente sono molto diversi dal valore stimato, segnalalo nella motivazione senza spostare la valutazione verso quei prezzi.",
        "Mantieni sempre quickSalePrice < reservePrice < democraticPrice e marketMin <= quickSalePrice <= democraticPrice <= marketMax.",
        "Mantieni dealerMarketMin <= dealerPurchasePrice <= dealerMarketMax. Il prezzo dealer rappresenta un ritiro professionale e normalmente non deve superare quickSalePrice.",
        "La motivazione deve essere breve, trasparente e comprensibile; cita in modo generico 'base prezzi ARVE' e/o 'dati ASCARI' senza inventare fonti.",
        "Non promettere certezza di vendita.",
      ].join("\n"),
      input: [
        {
          role: "user",
          content,
        },
      ],
      text: {
        format: zodTextFormat(arveResponseSchema, "ascari_arve_pricing"),
      },
      max_output_tokens: 3000,
    } as any,
    { timeout: timeoutMs }
  );

  const parsed = response.output_parsed as OpenAiArveParsed | null;
  if (!parsed) {
    throw new Error("OpenAI non ha restituito un output ARVE strutturato");
  }

  const usage = response.usage as any;

  return {
    ...parsed,
    privateMatchesCount: params.privateMatches.length,
    marketReferenceMatchesCount: params.marketReferences.length,
    marketReferenceQuality: marketSummary.quality,
    marketReferenceMedian: marketSummary.median,
    dealerReferenceMatchesCount: params.dealerReferences.length,
    dealerReferenceQuality: dealerSummary.quality,
    dealerReferenceMedian: dealerSummary.median,
    sourceType: resolveSourceType(
      params.privateMatches.length,
      params.marketReferences.length
    ),
    modelUsed: model,
    promptVersion,
    inputTokens: usage?.input_tokens ?? null,
    outputTokens: usage?.output_tokens ?? null,
    totalTokens: usage?.total_tokens ?? null,
    comparableItems: params.privateMatches,
    marketReferenceItems: params.marketReferences,
    dealerReferenceItems: params.dealerReferences,
    rawResponseJson: {
      responseId: response.id,
      status: response.status,
      parsed,
      marketReferenceSummary: marketSummary,
      dealerReferenceSummary: dealerSummary,
    },
  };
}
