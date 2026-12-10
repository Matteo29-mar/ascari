import React, { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";
import { http } from "../api";
import AscariPopup from "../components/AscariPopup";

type Cashout = { status: "REQUESTED" | "PAID" | "FAILED" | "CANCELLED"; stripeTransferId?: string | null; paidAt?: string | null } | null;
type Request = {
  id: number;
  status: string;
  candidateStatus: string;
  candidateId: number;
  car?: { coverUrl?: string; make: string; model: string; year: number };
  scheduledAt: string;
  pickupAddress: string;
  deliveryAddress: string;
  pickupDistanceKm: number;
  deliveryDistanceKm: number;
  feeEur: number;
  chat?: { id: number } | null;
  cashout?: Cashout;
};

const statusLabels: Record<string, string> = {
  MATCHING: "In attesa", ACCEPTED: "Accettato", IN_PROGRESS: "Ritiro effettuato",
  DELIVERED: "Consegnato", COMPLETED: "Completato", CANCELLED: "Annullato",
};

export default function TransporterDashboard() {
  const { getToken } = useAuth();
  const nav = useNavigate();
  const [requests, setRequests] = useState<Request[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [popup, setPopup] = useState<{ title: string; message: string; variant: "success" | "error" | "warning" | "info" } | null>(null);

  async function headers() {
    const t = await getToken();
    if (!t) throw new Error("Token mancante");
    return { Authorization: `Bearer ${t}` };
  }
  async function load() {
    const h = await headers();
    const r = await http.get("/transporter/requests", { headers: h });
    setRequests(r.data?.requests || []);
  }
  useEffect(() => {
    load().catch(e => setErr(e?.response?.data?.error || e.message)).finally(() => setLoading(false));
  }, []);

  async function perform(id: number, action: () => Promise<void>) {
    if (busyId !== null) return;
    try { setBusyId(id); await action(); await load(); }
    catch (e: any) { setPopup({ title: "Operazione non riuscita", message: e?.response?.data?.error || e.message, variant: "error" }); await load().catch(() => {}); }
    finally { setBusyId(null); }
  }
  function candidateAction(id: number, kind: "accept" | "decline") {
    perform(id, async () => {
      const r = await http.post(`/transporter/requests/${id}/${kind}`, {}, { headers: await headers() });
      if (r.data?.chatId) nav(`/transporter/chat/${r.data.chatId}`);
    });
  }
  function updateStatus(id: number, status: "IN_PROGRESS" | "DELIVERED" | "COMPLETED") {
    perform(id, async () => { await http.post(`/transporter/requests/${id}/status`, { status }, { headers: await headers() }); });
  }
  function cashout(id: number) {
    perform(id, async () => {
      const { data } = await http.post(`/transporter/requests/${id}/cashout`, {}, { headers: await headers() });
      const paid = data?.cashout?.status === "PAID";
      setPopup({
        title: paid ? "Compenso trasferito" : "Cashout in verifica",
        message: paid
          ? "Trasferimento registrato sul tuo account Stripe Connect. L'accredito bancario segue le tempistiche di Stripe."
          : "Il cashout è già stato richiesto. Controlla il resoconto per verificarne lo stato.",
        variant: paid ? "success" : "info",
      });
    });
  }

  return <>
    <h1>Trasporti ricevuti</h1>
    <p className="muted">Le richieste compaiono quando ritiro e consegna sono nel tuo raggio operativo e hai disponibilità per la data.</p>
    {loading && <p>Caricamento...</p>}
    {err && <p style={{ color: "salmon" }}>{err}</p>}
    <div style={{ display: "grid", gap: 12, marginTop: 18 }}>
      {requests.map(r => {
        const paying = busyId === r.id;
        const alreadyPaid = r.cashout?.status === "PAID";
        const pending = r.cashout?.status === "REQUESTED";
        const attempted = Boolean(r.cashout);
        return <div className="card" key={r.id}>
          <div className="card-body transporter-request-row">
            {r.car?.coverUrl ? <img src={r.car.coverUrl} alt="Veicolo" className="transporter-request-image" /> : <div className="transporter-request-image" />}
            <div>
              <h3 style={{ margin: "0 0 8px" }}>{r.car?.make} {r.car?.model} ({r.car?.year})</h3>
              <div><b>{new Date(r.scheduledAt).toLocaleString("it-IT")}</b></div>
              <div className="muted" style={{ marginTop: 6 }}>Ritiro: {r.pickupAddress} ({Number(r.pickupDistanceKm).toFixed(1)} km)</div>
              <div className="muted">Consegna: {r.deliveryAddress} ({Number(r.deliveryDistanceKm).toFixed(1)} km)</div>
              <div style={{ marginTop: 8 }}>Compenso: <b>{r.feeEur} €</b> • Stato: <b>{statusLabels[r.status] || r.status}</b></div>
            </div>
            <div className="transporter-request-actions">
              {r.candidateStatus === "PENDING" && <>
                <button className="btn" disabled={busyId !== null} onClick={() => candidateAction(r.id, "accept")}>{paying ? "Attendere..." : "Accetta"}</button>
                <button className="btn ghost" disabled={busyId !== null} onClick={() => candidateAction(r.id, "decline")}>Rifiuta</button>
              </>}
              {r.chat?.id && <button className="btn secondary" onClick={() => nav(`/transporter/chat/${r.chat!.id}`)}>Apri chat</button>}
              {r.candidateStatus === "ACCEPTED" && <button className="btn ghost" onClick={() => nav(`/transporter/documents?requestId=${r.id}`)}>Documenti trasporto</button>}
              {r.status === "ACCEPTED" && <button className="btn" disabled={busyId !== null} onClick={() => updateStatus(r.id, "IN_PROGRESS")}>Veicolo ritirato</button>}
              {r.status === "IN_PROGRESS" && <button className="btn" disabled={busyId !== null} onClick={() => updateStatus(r.id, "DELIVERED")}>Segna consegnato</button>}
              {r.status === "DELIVERED" && <button className="btn" disabled={busyId !== null} onClick={() => updateStatus(r.id, "COMPLETED")}>Completa trasporto</button>}
              {r.status === "COMPLETED" && (alreadyPaid
                ? <button className="btn secondary" disabled title="Trasferimento già registrato su Stripe Connect">✓ Cashout già effettuato</button>
                : pending
                  ? <button className="btn secondary" disabled>Cashout in verifica</button>
                  : attempted
                    ? <button className="btn secondary" disabled>Cashout da verificare</button>
                    : <button className="btn" disabled={busyId !== null} onClick={() => cashout(r.id)}>{paying ? "Elaborazione..." : "Ricevi compenso"}</button>
              )}
            </div>
          </div>
        </div>;
      })}
    </div>
    {!loading && !err && requests.length === 0 && <p>Nessuna richiesta disponibile.</p>}
    {popup && <AscariPopup {...popup} onClose={() => setPopup(null)} />}
  </>;
}
