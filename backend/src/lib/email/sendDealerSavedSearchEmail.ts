import { emailNotificationsEnabled, getResendClient } from "./resendClient";

type Input = {
  recipientEmail: string;
  recipientName?: string | null;
  savedSearchId: string;
  savedSearchName: string;
  radiusKm: number;
  car: {
    id: number;
    title?: string | null;
    make: string;
    model: string;
    year: number;
    mileageKm?: number | null;
    priceEur?: number | null;
    offerPrice1?: number | null;
    offerPrice2?: number | null;
    offerPrice3?: number | null;
    coverUrl?: string | null;
    photos?: string[] | null;
  };
  distanceKm: number;
};

export type DealerSavedSearchEmailResult =
  | { skipped: true; reason: string }
  | { skipped: false; emailId: string | null; recipient: string };

function env(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} non definita`);
  return value;
}

function trimSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatEuro(value: number) {
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);
}

function referencePrice(car: Input["car"]): number | null {
  if (Number(car.priceEur) > 0) return Number(car.priceEur);
  const offers = [car.offerPrice1, car.offerPrice2, car.offerPrice3]
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  return offers.length ? Math.min(...offers) : null;
}

function imageUrl(car: Input["car"], frontendUrl: string) {
  const raw = car.coverUrl || car.photos?.find(Boolean) || "";
  if (!raw) return `${frontendUrl}/cars/placeholder.jpg`;
  if (/^https?:\/\//i.test(raw)) return raw;

  const backendUrl = trimSlash(process.env.BACKEND_PUBLIC_URL?.trim() || "http://localhost:4002");
  if (raw.startsWith("/uploads/") || raw.startsWith("uploads/")) {
    return `${backendUrl}/${raw.replace(/^\/+/, "")}`;
  }

  const s3Base = process.env.ASCARI_CAR_IMAGES_PUBLIC_BASE_URL?.trim();
  if (s3Base && !raw.startsWith("/")) return `${trimSlash(s3Base)}/${raw}`;
  return raw.startsWith("/") ? `${frontendUrl}${raw}` : `${frontendUrl}/${raw}`;
}

export async function sendDealerSavedSearchEmail(
  input: Input
): Promise<DealerSavedSearchEmailResult> {
  if (!emailNotificationsEnabled()) {
    return { skipped: true, reason: "EMAIL_NOTIFICATIONS_ENABLED non è true" };
  }

  const frontendUrl = trimSlash(env("FRONTEND_URL"));
  const from = env("EMAIL_FROM");
  const testRecipient = process.env.EMAIL_TEST_RECIPIENT?.trim() || null;
  const recipient = testRecipient || input.recipientEmail.trim();
  if (!recipient) throw new Error("Email concessionaria non disponibile");

  const searchUrl = new URL("/cars", `${frontendUrl}/`);
  searchUrl.searchParams.set("savedSearch", input.savedSearchId);

  const carUrl = new URL(`/cars/${input.car.id}`, `${frontendUrl}/`).toString();
  const price = referencePrice(input.car);
  const title = input.car.title?.trim() || `${input.car.make} ${input.car.model}`;
  const firstName = input.recipientName?.trim()?.split(/\s+/)[0] || "concessionario";
  const img = imageUrl(input.car, frontendUrl);
  const logoUrl = `${frontendUrl}/logos/logocut.png`;

  const html = `
  <!doctype html>
  <html lang="it">
    <body style="margin:0;background:#0b0d10;color:#eef2f7;font-family:Arial,Helvetica,sans-serif;">
      <div style="max-width:680px;margin:0 auto;padding:30px 18px;">
        <div style="text-align:center;margin-bottom:22px;">
          <img src="${escapeHtml(logoUrl)}" alt="ASCARI" style="max-width:150px;height:auto;" />
        </div>
        <div style="background:#15191f;border:1px solid #2a313b;border-radius:18px;padding:24px;">
          <p style="margin:0 0 8px;color:#aeb8c6;">Ciao ${escapeHtml(firstName)},</p>
          <h1 style="margin:0 0 10px;font-size:24px;">Nuova auto compatibile</h1>
          <p style="margin:0 0 22px;color:#c8d0da;line-height:1.55;">
            Una nuova auto privata rispetta la ricerca <strong>${escapeHtml(input.savedSearchName)}</strong>
            entro ${escapeHtml(input.radiusKm)} km dalla tua concessionaria.
          </p>

          <a href="${escapeHtml(carUrl)}" style="display:block;text-decoration:none;color:inherit;background:#0f1318;border:1px solid #313945;border-radius:16px;overflow:hidden;">
            <img src="${escapeHtml(img)}" alt="${escapeHtml(title)}" style="display:block;width:100%;height:260px;object-fit:cover;background:#20252d;" />
            <div style="padding:18px;">
              <h2 style="margin:0 0 8px;font-size:21px;color:#ffffff;">${escapeHtml(title)}</h2>
              <div style="color:#b8c2cf;line-height:1.8;">
                ${escapeHtml(input.car.year)} · ${input.car.mileageKm != null ? `${escapeHtml(Number(input.car.mileageKm).toLocaleString("it-IT"))} km` : "Km non indicati"}<br/>
                ${price != null ? `<strong style="color:#ffffff;">${escapeHtml(formatEuro(price))}</strong> · ` : ""}${escapeHtml(input.distanceKm.toFixed(1))} km dalla concessionaria
              </div>
            </div>
          </a>

          <div style="text-align:center;margin-top:24px;">
            <a href="${escapeHtml(searchUrl.toString())}" style="display:inline-block;background:#ffffff;color:#111827;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:999px;">
              Apri la ricerca su ASCARI
            </a>
          </div>
          <p style="margin:18px 0 0;color:#8994a3;font-size:12px;line-height:1.5;text-align:center;">
            Il link apre ASCARI con la ricerca salvata e il raggio della concessionaria già attivi.
          </p>
        </div>
      </div>
    </body>
  </html>`;

  const resend = getResendClient();
  const { data, error } = await resend.emails.send({
    from,
    to: recipient,
    subject: `ASCARI · Nuova auto per “${input.savedSearchName}”`,
    html,
  });

  if (error) throw new Error(`Resend non ha inviato l'email: ${error.message}`);

  return { skipped: false, emailId: data?.id ?? null, recipient };
}
