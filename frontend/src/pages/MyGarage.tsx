import { useEffect, useState } from "react";
import {
  useAuth,
  SignedIn,
  SignedOut,
  RedirectToSignIn,
} from "@clerk/clerk-react";
import {
  getMyGarage,
  getCarQrStats,
  getDealerSubscription,
} from "../api";
import { Link, useNavigate } from "react-router-dom";
import LikeButton from "../components/LikeButton";
import InspectionBookingDialog from "../components/InspectionBookingDialog";
import AscariPopup from "../components/AscariPopup";
import QrStatsModal, { QrStats } from "../components/QrStatsModal";
import { useRole } from "../hooks/useRole";

type Car = {
  id: number;
  title: string;
  make: string;
  model: string;
  year: number;
  coverUrl?: string | null;
  photos?: string[] | null;
  likedByMe?: boolean;
  likes?: { id: string }[];

  isPeriziata?: boolean;
  periziaUploadedAt?: string | null;
  periziaDocUrl?: string | null;

  city?: string | null;

  paymentEnabled?: boolean;
  salePriceEur?: number | null;
  ascariFeeEur?: number | null;
  sellerNetEur?: number | null;

  marketStatus?: "AVAILABLE" | "SOLD_PENDING_REMOVAL" | "REMOVED_AFTER_SALE";
  soldAt?: string | null;
  removalScheduledAt?: string | null;
  visuallyRemovedAt?: string | null;
  paymentStatus?: string | null;
  dealerPlanSuspended?: boolean;
  dealerPlanSuspendedAt?: string | null;
};

type MyGarageResponse = {
  myCars: Car[];
  likedCars: Car[];
};

type PopupState = {
  open: boolean;
  title?: string;
  message?: string;
  variant?: "success" | "error" | "warning" | "info";
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
};

function BadgePerizia({ ok }: { ok: boolean }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 10px",
        borderRadius: 999,
        fontWeight: 800,
        fontSize: 12,
        border: ok
          ? "1px solid rgba(0,255,180,0.35)"
          : "1px solid rgba(239,68,68,0.45)",
        background: ok ? "rgba(0,255,180,0.12)" : "rgba(239,68,68,0.10)",
        color: ok ? "#b8ffe9" : "#ffb4b4",
      }}
      title={ok ? "Auto periziata" : "Auto non periziata"}
    >
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: ok ? "rgba(0,255,180,0.9)" : "rgba(239,68,68,0.9)",
          display: "inline-block",
        }}
      />
      Periziata: {ok ? "SI" : "NO"}
    </span>
  );
}

function PaymentBadge({ enabled }: { enabled: boolean }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 10px",
        borderRadius: 999,
        fontWeight: 800,
        fontSize: 12,
        border: enabled
          ? "1px solid rgba(105,210,255,0.30)"
          : "1px solid rgba(148,163,184,0.30)",
        background: enabled
          ? "rgba(105,210,255,0.14)"
          : "rgba(148,163,184,0.12)",
        color: enabled ? "#bfefff" : "#cbd5e1",
      }}
      title={enabled ? "Pagamento configurato" : "Pagamento non configurato"}
    >
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: enabled ? "#69d2ff" : "#94a3b8",
          display: "inline-block",
        }}
      />
      Pagamento: {enabled ? "SI" : "NO"}
    </span>
  );
}

function DealerPlanSuspendedBadge({ suspended }: { suspended?: boolean }) {
  if (!suspended) return null;

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 10px",
        borderRadius: 999,
        fontWeight: 900,
        fontSize: 12,
        border: "1px solid rgba(248,113,113,0.45)",
        background: "rgba(248,113,113,0.12)",
        color: "#fecaca",
      }}
      title="Auto temporaneamente non visibile nella vetrina pubblica perché l'abbonamento concessionaria non è attivo"
    >
      Sospesa dal piano
    </span>
  );
}

function SaleStatusBadge({ car }: { car: Car }) {
  const isSold =
    car.marketStatus === "SOLD_PENDING_REMOVAL" ||
    car.marketStatus === "REMOVED_AFTER_SALE" ||
    car.paymentStatus === "SOLD";

  if (!isSold) return null;

  const removalDate = car.removalScheduledAt
    ? new Date(car.removalScheduledAt)
    : null;

  const removalText =
    removalDate && !Number.isNaN(removalDate.getTime())
      ? `Rimozione automatica: ${removalDate.toLocaleDateString("it-IT")}`
      : "Rimozione a breve";

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 10px",
        borderRadius: 999,
        fontWeight: 900,
        fontSize: 12,
        border: "1px solid rgba(251,191,36,0.45)",
        background: "rgba(251,191,36,0.14)",
        color: "#fde68a",
      }}
      title={removalText}
    >
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: "#fbbf24",
          display: "inline-block",
        }}
      />
      Venduta · rimozione a breve
    </span>
  );
}

function normalizeGarage(payload: any): MyGarageResponse {
  if (
    payload &&
    Array.isArray(payload.myCars) &&
    Array.isArray(payload.likedCars)
  ) {
    return payload as MyGarageResponse;
  }

  const candidate = payload?.data ?? payload?.garage ?? payload;

  const myCars = Array.isArray(candidate?.myCars) ? candidate.myCars : [];
  const likedCars = Array.isArray(candidate?.likedCars)
    ? candidate.likedCars
    : [];

  return { myCars, likedCars };
}

function formatEuro(value?: number | null) {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0);
}

function MyGarageContent() {
  const { getToken } = useAuth();
  const nav = useNavigate();
  const { role } = useRole();
  const isDealer = role === "CONCESSIONARIO";

  const [data, setData] = useState<MyGarageResponse>({
    myCars: [],
    likedCars: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [reqCar, setReqCar] = useState<Car | null>(null);

  const [qrStatsOpen, setQrStatsOpen] = useState(false);
  const [qrStatsLoading, setQrStatsLoading] = useState(false);
  const [qrStats, setQrStats] = useState<QrStats | null>(null);
  const [isAdvancedDealer, setIsAdvancedDealer] = useState(false);

  const [popup, setPopup] = useState<PopupState>({
    open: false,
    message: "",
    variant: "info",
  });

  function openPopup(next: PopupState) {
    setPopup(next);
  }

  function closePopup() {
    setPopup({
      open: false,
      message: "",
      variant: "info",
    });
  }

  async function loadGarage() {
    setLoading(true);
    try {
      setError(null);
      const token = await getToken();

      if (!token) {
        setError("Utente non autenticato");
        setData({ myCars: [], likedCars: [] });
        return;
      }

      const res = await getMyGarage(token);
      const normalized = normalizeGarage(res);
      setData(normalized);

      if (isDealer) {
        try {
          const subscription = await getDealerSubscription(token);
          setIsAdvancedDealer(subscription?.current?.plan === "ADVANCED");
        } catch (subscriptionError) {
          console.error("Errore piano concessionaria:", subscriptionError);
          setIsAdvancedDealer(false);
        }
      } else {
        setIsAdvancedDealer(false);
      }
    } catch (e: any) {
      console.error("Errore caricamento garage:", e);
      setError(e?.message || "Errore caricamento garage");
      setData({ myCars: [], likedCars: [] });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadGarage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDealer]);

  async function openQrStats(car: Car) {
    try {
      const token = await getToken();

      if (!token) {
        openPopup({
          open: true,
          title: "Accesso richiesto",
          message: "Devi essere loggato per vedere le statistiche.",
          variant: "warning",
        });
        return;
      }

      setQrStatsLoading(true);

      const data = await getCarQrStats(car.id, token);

      setQrStats(data);
      setQrStatsOpen(true);
    } catch (e: any) {
      openPopup({
        open: true,
        title: "Errore statistiche",
        message:
          e?.response?.data?.error ||
          e?.message ||
          "Impossibile caricare le statistiche QR.",
        variant: "error",
      });
    } finally {
      setQrStatsLoading(false);
    }
  }

  if (loading) return <div>Caricamento garage...</div>;
  if (error) return <div style={{ color: "var(--danger)" }}>{error}</div>;

  const myCars = Array.isArray(data.myCars) ? data.myCars : [];
  const likedCars = Array.isArray(data.likedCars) ? data.likedCars : [];
  const privateActiveCount = myCars.filter(
    (car) =>
      car.marketStatus === "AVAILABLE" &&
      car.paymentStatus !== "SOLD" &&
      !car.soldAt &&
      !car.visuallyRemovedAt
  ).length;

  function handleNewPrivateCar() {
    if (!isDealer && privateActiveCount >= 10) {
      openPopup({
        open: true,
        title: "Limite auto raggiunto",
        message:
          "Hai troppe auto vendine alcune per inserirne di nuove, oppure elimina quelle che non riesci a vendere!",
        variant: "warning",
        confirmText: "Chiudi",
      });
      return;
    }

    nav("/cars/new");
  }



  return (
    <div style={{ padding: "2rem 1rem" }}>
      {popup.open && (
        <AscariPopup
          title={popup.title}
          message={popup.message}
          variant={popup.variant}
          confirmText={popup.confirmText}
          cancelText={popup.cancelText}
          onConfirm={popup.onConfirm}
          onCancel={closePopup}
          onClose={closePopup}
        />
      )}
      {qrStatsOpen && qrStats && (
          <QrStatsModal
            stats={qrStats}
            hideDealerQrMetrics={isDealer && isAdvancedDealer}
            onClose={() => {
              setQrStatsOpen(false);
              setQrStats(null);
            }}
          />
        )}

      <div className="garage-title-row">
        <h1 style={{ margin: 0 }}>Il mio garage</h1>
        <div className="garage-title-actions">
          {!isDealer && (
            <span
              className={`garage-car-limit-badge${privateActiveCount >= 10 ? " limit" : ""}`}
              title="Massimo 10 auto private contemporaneamente pubblicate"
            >
              {privateActiveCount} / 10 auto
            </span>
          )}
          <button className="btn" type="button" onClick={handleNewPrivateCar}>
            + Inserisci auto
          </button>
        </div>
      </div>



      <section>
        <h2>Le mie auto</h2>
        {myCars.length === 0 && <p>Non hai ancora caricato auto.</p>}

        <div className="grid">
          {myCars.map((car, index) => {
            const imgSrc =
              car.coverUrl ||
              (Array.isArray(car.photos) && car.photos[0]) ||
              "/cars/placeholder.jpg";

            const periziata = !!car.isPeriziata;

            return (
              <article key={car.id} className="card garage-car-card">
                <img src={imgSrc} className="card-image" alt={`${car.make} ${car.model}`} loading={index < 3 ? "eager" : "lazy"} decoding="async" />

                <div className="card-body">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 10,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <h3 style={{ margin: 0 }}>{car.title}</h3>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <SaleStatusBadge car={car} />
                      <DealerPlanSuspendedBadge suspended={car.dealerPlanSuspended} />
                      <BadgePerizia ok={periziata} />
                      <PaymentBadge enabled={!!car.paymentEnabled} />
                    </div>
                  </div>

                  <p>
                    {car.make} {car.model} ({car.year})
                  </p>

                  {car.paymentEnabled && (
                    <div
                      style={{
                        marginTop: 10,
                        display: "grid",
                        gap: 10,
                        gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                      }}
                    >
                      <MiniValue label="Prezzo vendita" value={formatEuro(car.salePriceEur)} />
                      <MiniValue label="Commissione Ascari" value={formatEuro(car.ascariFeeEur)} />
                      <MiniValue label="Netto venditore" value={formatEuro(car.sellerNetEur)} />
                    </div>
                  )}

                  {!periziata && (
                    <div style={{ marginTop: 10 }}>
                      <div
                        style={{
                          display: "flex",
                          gap: 10,
                          flexWrap: "wrap",
                          alignItems: "center",
                        }}
                      >
                        <button
                          className="btn"
                          type="button"
                          onClick={() => setReqCar(car)}
                          title="Invia richiesta perizia"
                        >
                          Contatta periziatore
                        </button>
                      </div>

                      <p
                        className="muted"
                        style={{ marginTop: 8, marginBottom: 0 }}
                      >
                        Scegli giorno e orario per confrontare le officine disponibili vicino all’auto.
                      </p>
                    </div>
                  )}

                  <div className="card-actions garage-owner-actions">
                    <Link className="btn garage-action-primary" to={`/cars/${car.id}`}>
                      Dettaglio modello <span aria-hidden="true">↗</span>
                    </Link>

                    {car.marketStatus === "SOLD_PENDING_REMOVAL" ||
                    car.marketStatus === "REMOVED_AFTER_SALE" ||
                    car.paymentStatus === "SOLD" ? (
                      <button
                        className="btn secondary"
                        type="button"
                        onClick={() => nav(`/history`)}
                      >
                        Vai allo storico
                      </button>
                    ) : (
                      <button
                        className="btn secondary"
                        type="button"
                        onClick={() => nav(`/cars/${car.id}`)}
                      >
                        Configura pagamento
                      </button>
                    )}
                    {(!isDealer || isAdvancedDealer) && (
                      <button
                        className="btn secondary"
                        type="button"
                        onClick={() => openQrStats(car)}
                        disabled={qrStatsLoading}
                      >
                        {qrStatsLoading ? "Caricamento..." : "Statistiche"}
                      </button>
                    )}

                    <LikeButton
                      carId={car.id}
                      initialLiked={car.likedByMe ?? false}
                      disabled={true}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section style={{ marginTop: "2.5rem" }}>
        <h2>Le auto che mi piacciono</h2>
        {likedCars.length === 0 && <p>Non hai ancora messo Mi piace.</p>}

        <div className="grid">
          {likedCars.map((car) => {
            const imgSrc =
              car.coverUrl ||
              (Array.isArray(car.photos) && car.photos[0]) ||
              "/cars/placeholder.jpg";

            return (
              <article key={car.id} className="card garage-car-card">
                <img src={imgSrc} className="card-image" alt={`${car.make} ${car.model}`} loading="lazy" decoding="async" />

                <div className="card-body">
                  <h3>{car.title}</h3>
                  <p>
                    {car.make} {car.model} ({car.year})
                  </p>

                  <div className="card-actions garage-liked-actions">
                    <LikeButton carId={car.id} initialLiked={true} />
                    <Link className="btn garage-action-primary" to={`/cars/${car.id}`}>
                      Dettaglio modello <span aria-hidden="true">↗</span>
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {reqCar && (
        <InspectionBookingDialog carId={reqCar.id} carLabel={reqCar.title} onClose={() => setReqCar(null)}
          onBooked={() => {
            setReqCar(null);
            openPopup({ open: true, title: "Richiesta inviata", message: "Il periziatore scelto ha ricevuto la richiesta di appuntamento.", variant: "success" });
          }} />
      )}
    </div>
  );
}

function MiniValue({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        border: "1px solid rgba(255,255,255,0.10)",
        background: "rgba(255,255,255,0.03)",
        borderRadius: 14,
        padding: 12,
      }}
    >
      <div className="muted" style={{ marginBottom: 6 }}>
        {label}
      </div>
      <b>{value}</b>
    </div>
  );
}

export default function MyGaragePage() {
  return (
    <>
      <SignedIn>
        <MyGarageContent />
      </SignedIn>
      <SignedOut>
        <RedirectToSignIn />
      </SignedOut>
    </>
  );
}