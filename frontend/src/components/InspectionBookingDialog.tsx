import { useState, type FormEvent } from "react";
import { useAuth } from "@clerk/clerk-react";
import { http } from "../api";
import AscariPopup from "./AscariPopup";

type Option = {
  inspectorId: string;
  workshopName: string;
  city: string | null;
  distanceKm: number;
  priceCents: number;
  description: string;
  slotId: number;
};

type Booking = {
  startAt: string;
  endAt: string;
  inspector: { workshopName: string };
  quotedPriceCents: number;
  quotedPriceDescription: string;
};

type Props = {
  carId: number;
  carLabel: string;
  offerId?: number;
  onClose: () => void;
  onBooked: (chatId: number | null) => void;
};

const euros = (cents: number) => (cents / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const todayInRome = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());

export default function InspectionBookingDialog({ carId, carLabel, offerId, onClose, onBooked }: Props) {
  const { getToken } = useAuth();
  const [day, setDay] = useState(todayInRome);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("10:00");
  const [options, setOptions] = useState<Option[]>([]);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function headers() {
    const token = await getToken();
    if (!token) throw new Error("Accedi per richiedere la perizia.");
    return { Authorization: `Bearer ${token}` };
  }

  function clearResults() {
    setOptions([]);
    setMessage("");
    setError("");
  }

  const searchParams = { carId, requestedDate: day, startTime: start, endTime: end };

  async function search(event: FormEvent) {
    event.preventDefault();
    clearResults();
    if (end <= start) {
      setError("L’ora di fine deve seguire quella di inizio.");
      return;
    }
    setBusy(true);
    try {
      const { data } = await http.post("/inspector/inspections/options", searchParams, { headers: await headers() });
      setOptions(data.options);
      setMessage(data.message || "");
      setBooking(data.existing ?? null);
    } catch (e: any) {
      setError(e?.response?.data?.error || e.message || "Ricerca non riuscita.");
    } finally { setBusy(false); }
  }

  async function choose(option?: Option) {
    setBusy(true);
    setError("");
    let reserved = Boolean(booking);
    try {
      const auth = { headers: await headers() };
      if (option) {
        const { data } = await http.post("/inspector/inspections/request", {
          ...searchParams, slotId: option.slotId, inspectorId: option.inspectorId,
          priceCents: option.priceCents, description: option.description,
        }, auth);
        setBooking(data.request);
        setOptions([]);
        reserved = true;
      }
      if (offerId) {
        const { data } = await http.post(`/offers/${offerId}/accept`, {}, auth);
        onBooked(data.chatId ?? null);
      } else {
        onBooked(null);
      }
    } catch (e: any) {
      const detail = e?.response?.data?.error || e.message || "Operazione non riuscita.";
      setError(reserved && offerId ? `La perizia è prenotata. Accettazione offerta da completare. ${detail}` : detail);
      if (!reserved && e?.response?.status === 409) setOptions([]);
    } finally { setBusy(false); }
  }

  return (
    <AscariPopup title="Contatta periziatore" confirmText="Chiudi" onClose={onClose}
      maxWidth={690} loading={busy} closeOnBackdrop={!busy}>
      <div className="inspection-booking-content">
        <p><strong>{carLabel}</strong></p>
        {booking ? (
          <article className="inspection-quote-card">
            <strong>Perizia già richiesta a {booking.inspector.workshopName}</strong>
            <span>{new Date(booking.startAt).toLocaleString("it-IT", { timeZone: "Europe/Rome" })} –{" "}
              {new Date(booking.endAt).toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" })}</span>
            <b>{euros(booking.quotedPriceCents)}</b>
            <p className="inspection-price-description">{booking.quotedPriceDescription}</p>
            {offerId && <button className="btn" type="button" disabled={busy} onClick={() => choose()}>Accetta offerta con questa perizia</button>}
          </article>
        ) : (
          <>
            <form className="inspection-booking-fields" onSubmit={search}>
              <label>Giorno<input className="input" type="date" required min={todayInRome()} value={day} disabled={busy}
                onChange={e => { setDay(e.target.value); clearResults(); }} /></label>
              <label>Ora inizio<input className="input" type="time" required value={start} disabled={busy}
                onChange={e => { setStart(e.target.value); clearResults(); }} /></label>
              <label>Ora fine<input className="input" type="time" required value={end} disabled={busy}
                onChange={e => { setEnd(e.target.value); clearResults(); }} /></label>
              <button className="btn secondary" disabled={busy}>Cerca disponibilità</button>
            </form>
            {message && <p role="status">{message}</p>}
            {options.length > 0 && (
              <div className="inspection-quote-grid" aria-label="Officine disponibili">
                {options.map(option => (
                  <article key={option.inspectorId} className="inspection-quote-card">
                    <strong>{option.workshopName}</strong>
                    <small>{option.city && `${option.city} · `}{option.distanceKm.toLocaleString("it-IT", { maximumFractionDigits: 1 })} km dall’auto</small>
                    <b>{euros(option.priceCents)}</b>
                    <p className="inspection-price-description">{option.description}</p>
                    <button className="btn" type="button" disabled={busy} aria-label={`Scegli ${option.workshopName}`}
                      onClick={() => choose(option)}>Scegli</button>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </AscariPopup>
  );
}
