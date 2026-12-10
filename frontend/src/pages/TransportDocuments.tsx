import React, { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useSearchParams } from "react-router-dom";
import { http } from "../api";
import AscariPopup from "../components/AscariPopup";

type Transport = {
  id: number;
  scheduledAt: string;
  status: string;
  pickupAddress: string;
  deliveryAddress: string;
  car?: { make: string; model: string; year: number };
  _count?: { documents: number };
};
type Document = {
  id: number;
  requestId: number;
  type: "PICKUP" | "DELIVERY" | "OTHER";
  name: string;
  createdAt: string;
  request?: { car?: { make: string; model: string; year: number } };
};
const typeName: Record<Document["type"], string> = {
  PICKUP: "Ritiro / presa in carico", DELIVERY: "Consegna", OTHER: "Altro",
};

export default function TransportDocuments() {
  const { getToken } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [transports, setTransports] = useState<Transport[]>([]);
  const [docs, setDocs] = useState<Document[]>([]);
  const requestId = searchParams.get("requestId") || "";
  const [type, setType] = useState<Document["type"]>("PICKUP");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [popup, setPopup] = useState<{ title: string; message: string; variant: "success" | "error" | "warning" } | null>(null);

  async function headers() {
    const t = await getToken();
    if (!t) throw new Error("Token mancante");
    return { Authorization: `Bearer ${t}` };
  }
  async function load() {
    const hd = await headers();
    const [r, d] = await Promise.all([
      http.get("/transporter/documents/requests", { headers: hd }),
      http.get("/transporter/documents", { headers: hd }),
    ]);
    setTransports(r.data?.requests || []);
    setDocs(d.data?.documents || []);
  }
  useEffect(() => { load().catch(e => setError(e?.response?.data?.error || e.message)); }, []);
  async function upload() {
    if (!requestId || !file) { setPopup({ title: "Documento mancante", message: "Seleziona un trasporto e un file.", variant: "warning" }); return; }
    if (file.size > 10 * 1024 * 1024) { setPopup({ title: "File troppo grande", message: "La dimensione massima è 10 MB.", variant: "warning" }); return; }
    if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPopup({ title: "Formato non supportato", message: "Carica PDF, JPG, PNG o WebP.", variant: "warning" }); return;
    }
    setBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      await http.post(`/transporter/requests/${requestId}/documents`, { name: file.name, type, dataUrl }, { headers: await headers() });
      setFile(null);
      const input = document.getElementById("transport-document-file") as HTMLInputElement | null;
      if (input) input.value = "";
      await load();
      setPopup({ title: "Documento caricato", message: "Il documento è disponibile alle persone autorizzate coinvolte nel trasporto.", variant: "success" });
    } catch (e: any) { setPopup({ title: "Errore upload", message: e?.response?.data?.error || e.message, variant: "error" }); }
    finally { setBusy(false); }
  }
  async function download(doc: Document) {
    try {
      const r = await http.get(`/transporter/documents/${doc.id}/file`, { headers: await headers(), responseType: "blob" });
      const fileUrl = URL.createObjectURL(r.data);
      const link = document.createElement("a");
      link.href = fileUrl; link.download = doc.name;
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
    } catch (e: any) { setPopup({ title: "Download non riuscito", message: e?.message || "Impossibile recuperare il file", variant: "error" }); }
  }
  const visible = requestId ? docs.filter(d => String(d.requestId) === requestId) : docs;
  const selected = transports.find(t => String(t.id) === requestId);

  return <div className="transporter-documents-page">
    <span className="inspector-register-badge">ARCHIVIO TRASPORTI</span>
    <h1>Documenti trasporto</h1>
    <p className="muted">Fotografie e verbali di ritiro e consegna, condivisi soltanto con le parti autorizzate. Seleziona un trasporto senza doverne digitare l'ID.</p>
    {error && <p style={{ color: "salmon" }}>{error}</p>}
    <div className="card"><div className="card-body">
      <h2>Carica documento</h2>
      <div className="transporter-document-form">
        <label>Trasporto
          <select className="input" value={requestId} onChange={e => setSearchParams(e.target.value ? { requestId: e.target.value } : {})}>
            <option value="">Seleziona un trasporto</option>
            {transports.map(t => <option key={t.id} value={t.id}>#{t.id} · {t.car?.make} {t.car?.model} · {new Date(t.scheduledAt).toLocaleDateString("it-IT")} ({t.status})</option>)}
          </select>
        </label>
        <label>Tipologia
          <select className="input" value={type} onChange={e => setType(e.target.value as Document["type"])}>
            <option value="PICKUP">Ritiro / presa in carico</option>
            <option value="DELIVERY">Consegna</option>
            <option value="OTHER">Altro</option>
          </select>
        </label>
        <label>File (PDF o foto, max 10 MB)
          <input id="transport-document-file" className="input" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={e => setFile(e.target.files?.[0] || null)} />
        </label>
        <button className="btn" disabled={busy || !requestId || !file} onClick={upload}>{busy ? "Caricamento..." : "Carica documento"}</button>
      </div>
      {selected && <p className="muted" style={{ marginTop: 12 }}>Tratta: {selected.pickupAddress} → {selected.deliveryAddress}</p>}
    </div></div>
    <section style={{ marginTop: 20 }}>
      <h2>Archivio documenti {requestId ? `del trasporto #${requestId}` : ""}</h2>
      {visible.length === 0 && <p className="muted">Nessun documento presente per questa selezione.</p>}
      <div className="transporter-documents-list">
        {visible.map(d => <div className="card" key={d.id}><div className="card-body transporter-document-item">
          <div><strong>{d.name}</strong>
            <div className="muted">{d.request?.car?.make} {d.request?.car?.model} · Trasporto #{d.requestId} · {typeName[d.type] || "Altro"} · {new Date(d.createdAt).toLocaleString("it-IT")}</div>
          </div>
          <button className="btn secondary" onClick={() => download(d)}>Scarica</button>
        </div></div>)}
      </div>
    </section>
    {popup && <AscariPopup {...popup} onClose={() => setPopup(null)} />}
  </div>;
}
