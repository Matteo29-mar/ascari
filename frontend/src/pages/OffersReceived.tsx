import React, { useEffect, useRef, useState } from "react";
import { http } from "../api";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import InspectionBookingDialog from "../components/InspectionBookingDialog";
import AscariPopup from "../components/AscariPopup";

type Offer = {
  id: number;
  amount: number;
  status: string;
  createdAt: string;
  buyer: { name?: string; email: string };
  chatId?: number | null;
  chat?: { id: number } | null;
  car: {
    id: number;
    title?: string | null;
    make: string;
    model: string;
    photos?: string[] | null;
    coverUrl?: string | null;
    isPeriziata?: boolean;

    paymentStatus?: string | null;
    marketStatus?: "AVAILABLE" | "SOLD_PENDING_REMOVAL" | "REMOVED_AFTER_SALE";
    soldAt?: string | null;
    removalScheduledAt?: string | null;
    visuallyRemovedAt?: string | null;
  };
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

function normalizeOffers(payload: any): Offer[] {
  if (Array.isArray(payload)) return payload as Offer[];
  if (payload && Array.isArray(payload.offers)) return payload.offers as Offer[];
  if (payload && Array.isArray(payload.data)) return payload.data as Offer[];
  if (payload && Array.isArray(payload.items)) return payload.items as Offer[];
  if (payload && Array.isArray(payload.result)) return payload.result as Offer[];
  return [];
}

export default function OffersReceived() {
  const [list, setList] = useState<Offer[]>([]);
  const [confirmOfferId, setConfirmOfferId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [reqOffer, setReqOffer] = useState<Offer | null>(null);

  const [popup, setPopup] = useState<PopupState>({
    open: false,
    message: "",
    variant: "info",
  });

  const { getToken } = useAuth();
  const nav = useNavigate();

  const [searchParams] = useSearchParams();

  const offerIdFromEmail = (() => {
    const raw = searchParams.get("offerId");

    if (!raw) return null;

    const parsed = Number(raw);

    if (!Number.isInteger(parsed) || parsed <= 0) {
      return null;
    }

    return parsed;
  })();

  const offerElementsRef = useRef<
    Record<number, HTMLDivElement | null>
  >({});
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
  if (loading || !offerIdFromEmail) {
    return;
  }

  const selectedElement =
    offerElementsRef.current[offerIdFromEmail];

  if (!selectedElement) {
    return;
  }

  const timeout = window.setTimeout(() => {
    selectedElement.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, 150);

  return () => {
    window.clearTimeout(timeout);
  };
}, [loading, list, offerIdFromEmail]);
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

  async function load() {
    setLoading(true);
    setErr(null);

    try {
      const token = await getToken();
      if (!token) {
        setErr("Utente non autenticato");
        setList([]);
        return;
      }

      const res = await http.get("/offers/received", {
        headers: { Authorization: `Bearer ${token}` },
      });

      const offers = normalizeOffers(res.data)
        .map((offer) => ({
          ...offer,
          chatId: offer.chatId ?? offer.chat?.id ?? null,
        }))
        .filter((offer) => {
          const car = offer.car;

          const removed =
            car?.marketStatus === "REMOVED_AFTER_SALE" ||
            !!car?.visuallyRemovedAt;

          if (removed) return false;

          if (offer.status === "CLOSED_SOLD") return false;

          if (car?.marketStatus === "SOLD_PENDING_REMOVAL") {
            return offer.status === "ACCEPTED";
          }

          return true;
        });

      setList(offers);
    } catch (e: any) {
      console.error("Errore caricamento offerte ricevute:", e);
      setErr(e?.response?.data?.error || e?.message || "Errore caricamento offerte");
      setList([]);
    } finally {
      setLoading(false);
    }
  }

  async function respond(id: number, action: "accept" | "decline") {
    setErr(null);

    try {
      const token = await getToken();
      if (!token) {
        setErr("Utente non autenticato");
        return;
      }

      const currentOffer = list.find((o) => o.id === id);

      if (action === "accept" && currentOffer && !currentOffer.car?.isPeriziata) {
        setReqOffer(currentOffer);
        return;
      }

      const res = await http.post(
        `/offers/${id}/${action}`, {}, { headers: { Authorization: `Bearer ${token}` } }
      );

      const chatIdFromServer = res?.data?.chatId ?? null;

      setList((prev) =>
        (Array.isArray(prev) ? prev : []).map((o) =>
          o.id === id
            ? {
                ...o,
                status: action === "accept" ? "ACCEPTED" : "DECLINED",
                chatId: chatIdFromServer ?? o.chatId ?? null,
              }
            : o
        )
      );

      if (action === "accept" && chatIdFromServer) nav(`/chat/${chatIdFromServer}`);
    } catch (e: any) {
      console.error("Errore risposta offerta:", e);
      setErr(e?.response?.data?.error || e?.message || "Errore aggiornamento offerta");
    }
  }

  async function deleteOffer(id: number, force = false) {
    setErr(null);

    try {
      const token = await getToken();
      if (!token) {
        setErr("Utente non autenticato");
        return;
      }

      await http.delete(`/offers/${id}${force ? "?force=true" : ""}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      setConfirmOfferId(null);
      setList((prev) => (Array.isArray(prev) ? prev : []).filter((o) => o.id !== id));
    } catch (e: any) {
      console.error("Errore eliminazione offerta:", e);
      setErr(e?.response?.data?.error || e?.message || "Errore eliminazione offerta");
    }
  }

  const safeList = Array.isArray(list) ? list : [];

  return (
    <div>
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

      <h1 className="h1">Offerte ricevute</h1>

      {loading && <p className="muted">Caricamento offerte...</p>}
      {err && <p style={{ color: "var(--danger)" }}>{err}</p>}

      {!loading && safeList.length === 0 && (
        <p className="muted">Nessuna offerta ricevuta.</p>
      )}

      {safeList.map((offer) => {
        const cover =
          offer.car?.coverUrl ||
          (Array.isArray(offer.car?.photos) && offer.car.photos?.[0]) ||
          "/cars/placeholder.jpg";
        const carSold =
          offer.car?.marketStatus === "SOLD_PENDING_REMOVAL" ||
          offer.car?.marketStatus === "REMOVED_AFTER_SALE" ||
          offer.car?.paymentStatus === "SOLD";

        const carRemoved =
          offer.car?.marketStatus === "REMOVED_AFTER_SALE" ||
          !!offer.car?.visuallyRemovedAt;

        if (carRemoved) return null;
        return (
          <div
            key={offer.id}
            id={`offer-${offer.id}`}
            ref={(node) => {
              offerElementsRef.current[offer.id] = node;
            }}
            className="card"
            style={{
              marginBottom: 14,
              scrollMarginTop: 110,

              ...(offer.id === offerIdFromEmail
                ? {
                    border: "2px solid #00ffaa",
                    boxShadow:
                      "0 0 0 4px rgba(0,255,170,0.14), 0 14px 40px rgba(0,0,0,0.32)",
                  }
                : {}),
            }}
          >
            <div className="card-body row" style={{ alignItems: "center", gap: 20 }}>
              <img
                src={cover}
                alt="car"
                style={{ width: 120, height: 80, objectFit: "cover", borderRadius: 8 }}
              />

              <div style={{ flex: 1 }}>
                <b>
                  {offer.car?.make} {offer.car?.model}
                </b>
                <p className="muted">Da: {offer.buyer?.name || offer.buyer?.email}</p>
                <p>
                  Offerta: <b>{offer.amount} €</b>
                </p>
                <p className="muted">
                  Periziata: <b>{offer.car?.isPeriziata ? "SI" : "NO"}</b>
                </p>

                {carSold && (
                  <p
                    style={{
                      display: "inline-flex",
                      marginTop: 6,
                      padding: "4px 8px",
                      borderRadius: 999,
                      border: "1px solid rgba(251,191,36,0.35)",
                      background: "rgba(251,191,36,0.12)",
                      color: "#fde68a",
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    Auto venduta · gestione temporanea
                  </p>
                )}
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  minWidth: 140,
                }}
              >
                <span
                  style={{
                    padding: "4px 10px",
                    borderRadius: 6,
                    background:
                      offer.status === "ACCEPTED"
                        ? "#00ffcc"
                        : offer.status === "PENDING"
                        ? "#ffaa00"
                        : "#ff4444",
                    color: "#000",
                    fontWeight: 600,
                    textAlign: "center",
                  }}
                >
                  {offer.status}
                </span>

                {offer.status === "ACCEPTED" && offer.chatId && (
                  <button
                    className="btn"
                    style={{ background: "#0066ff", color: "white" }}
                    onClick={() => nav(`/chat/${offer.chatId}`)}
                  >
                    💬 Apri chat
                  </button>
                )}

                {offer.status !== "PENDING" && (
                  <button
                    className="btn secondary"
                    style={{ background: "#ff4444", color: "white" }}
                    onClick={() => {
                      if (offer.status === "ACCEPTED") {
                        setConfirmOfferId(offer.id);
                      } else {
                        deleteOffer(offer.id);
                      }
                    }}
                  >
                    🗑 Elimina
                  </button>
                )}
              </div>

              {offer.status === "PENDING" && !carSold && (
                <div className="row" style={{ gap: 8, marginLeft: 10 }}>
                  <button
                    className="btn"
                    style={{ background: "#00ffaa", color: "#000" }}
                    onClick={() => respond(offer.id, "accept")}
                  >
                    Accetta
                  </button>

                  <button
                    className="btn secondary"
                    style={{ background: "#ff6666", color: "#fff" }}
                    onClick={() => respond(offer.id, "decline")}
                  >
                    Rifiuta
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}

      {confirmOfferId && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>Eliminare la chat?</h3>
            <p>
              Eliminando l’offerta verrà cancellata <b>tutta la conversazione</b>.
            </p>

            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setConfirmOfferId(null)}>
                No
              </button>

              <button className="btn danger" onClick={() => deleteOffer(confirmOfferId, true)}>
                Sì, elimina
              </button>
            </div>
          </div>
        </div>
      )}

      {reqOffer && (
        <InspectionBookingDialog carId={reqOffer.car.id} carLabel={reqOffer.car.title || `${reqOffer.car.make} ${reqOffer.car.model}`}
          offerId={reqOffer.id} onClose={() => setReqOffer(null)}
          onBooked={chatId => {
            setList(previous => previous.map(o => o.id === reqOffer.id ? { ...o, status: "ACCEPTED", chatId } : o));
            setReqOffer(null);
            openPopup({
              open: true, title: "Offerta accettata", message: "L’auto ha un appuntamento per la perizia.",
              variant: "success", confirmText: chatId ? "Apri chat offerta" : "Chiudi",
              cancelText: "Chiudi", onConfirm: chatId ? () => { closePopup(); nav(`/chat/${chatId}`); } : undefined,
            });
          }} />
      )}
    </div>
  );
}