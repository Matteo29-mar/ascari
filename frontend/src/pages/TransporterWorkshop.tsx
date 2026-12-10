import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";
import { http } from "../api";
import AscariPopup from "../components/AscariPopup";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import itLocale from "@fullcalendar/core/locales/it";

type Profile = {
  id: string;
  businessName: string;
  city: string;
  address: string;
  email: string;
  phone: string;
  radiusKm: number;
  workStartMin: number;
  workEndMin: number;
};
type Slot = { id: number; startAt: string; endAt: string; isAvailable: boolean };
type Transport = {
  id: number;
  status: string;
  scheduledAt: string;
  candidateStatus: string;
  car?: { make?: string; model?: string; year?: number };
};
type Mode = "hour" | "day" | "multi";
type Popup = {
  title: string; message: string; variant: "success" | "error" | "warning" | "info";
  onConfirm?: () => void; confirmText?: string; cancelText?: string;
};

function hhmm(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}
function mins(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}
function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function localISO(date: string, time: string) {
  return new Date(`${date}T${time}:00`).toISOString();
}
function addDays(day: string, count: number) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + count);
  return dateKey(d);
}

export default function TransporterWorkshop() {
  const { getToken } = useAuth();
  const nav = useNavigate();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [form, setForm] = useState<Profile | null>(null);
  const [workStart, setWorkStart] = useState("09:00");
  const [workEnd, setWorkEnd] = useState("18:00");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [requests, setRequests] = useState<Transport[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [day, setDay] = useState("");
  const [endDay, setEndDay] = useState("");
  const [mode, setMode] = useState<Mode>("hour");
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("10:00");
  const [modalOpen, setModalOpen] = useState(false);

  async function headers() {
    const t = await getToken();
    if (!t) throw new Error("Token mancante");
    return { Authorization: `Bearer ${t}` };
  }
  async function reload(refreshProfile = false) {
    const hd = await headers();
    const [a, b, c] = await Promise.all([
      http.get("/transporter/me", { headers: hd }),
      http.get("/transporter/slots", { headers: hd }),
      http.get("/transporter/requests", { headers: hd }),
    ]);
    const current: Profile | null = a.data?.transporterProfile || null;
    setProfile(current);
    if (current && (refreshProfile || !form)) {
      setForm(current);
      setWorkStart(hhmm(current.workStartMin ?? 540));
      setWorkEnd(hhmm(current.workEndMin ?? 1080));
      setStart(hhmm(current.workStartMin ?? 540));
      setEnd(hhmm(Math.min((current.workStartMin ?? 540) + 60, current.workEndMin ?? 1080)));
    }
    setSlots(b.data?.slots || []);
    setRequests(c.data?.requests || []);
  }
  useEffect(() => {
    reload(true).catch(e => setPopup({ title: "Errore caricamento", message: e?.response?.data?.error || e.message, variant: "error" }))
      .finally(() => setLoading(false));
  }, []);

  const events = useMemo(() => [
    ...slots.filter(s => s.isAvailable).map(s => ({
      id: `slot-${s.id}`, title: "Disponibile", start: s.startAt, end: s.endAt,
      backgroundColor: "#46e5bd", borderColor: "#46e5bd", textColor: "#071c1c",
      extendedProps: { kind: "SLOT", slotId: s.id },
    })),
    ...requests.filter(r => r.candidateStatus === "ACCEPTED" && r.status !== "CANCELLED")
      .map(r => ({
        id: `transport-${r.id}`, title: `Trasporto #${r.id} · ${r.car?.make || ""} ${r.car?.model || ""}`,
        start: dateKey(new Date(r.scheduledAt)), allDay: true,
        backgroundColor: r.status === "COMPLETED" ? "#64748b" : "#3b82f6",
        borderColor: r.status === "COMPLETED" ? "#64748b" : "#3b82f6",
        textColor: "#fff", extendedProps: { kind: "BOOKING", requestId: r.id },
      })),
  ], [slots, requests]);

  function openDay(date: Date) {
    const dayString = dateKey(date);
    setDay(dayString); setEndDay(dayString);
    setStart(workStart); setEnd(hhmm(Math.min(mins(workStart) + 60, mins(workEnd))));
    setMode("hour"); setModalOpen(true);
  }
  async function saveProfile() {
    if (!form) return;
    if (mins(workEnd) <= mins(workStart) || mins(workStart) < 0 || mins(workEnd) > 1440) {
      setPopup({ title: "Orari non validi", message: "L'orario di fine lavoro deve essere successivo a quello di inizio.", variant: "warning" });
      return;
    }
    if (form.radiusKm < 5 || form.radiusKm > 500) {
      setPopup({ title: "Raggio non valido", message: "Inserisci un raggio operativo da 5 a 500 km.", variant: "warning" });
      return;
    }
    setBusy(true);
    try {
      await http.put("/transporter/me", { ...form, radiusKm: Number(form.radiusKm), workStartMin: mins(workStart), workEndMin: mins(workEnd) }, { headers: await headers() });
      await reload(true);
      setPopup({ title: "Profilo aggiornato", message: "I dati della tua attività sono stati salvati.", variant: "success" });
    } catch (e: any) { setPopup({ title: "Errore salvataggio", message: e?.response?.data?.error || e.message, variant: "error" }); }
    finally { setBusy(false); }
  }
  async function createAvailability() {
    if (!day) return;
    const firstDay = day;
    const lastDay = mode === "multi" ? endDay : day;
    if (!lastDay || lastDay < firstDay) {
      setPopup({ title: "Date non valide", message: "La data finale deve essere successiva o uguale alla data iniziale.", variant: "warning" }); return;
    }
    const length = Math.round((new Date(`${lastDay}T12:00:00`).getTime() - new Date(`${firstDay}T12:00:00`).getTime()) / 86400000) + 1;
    if (length > 31 || length < 1) {
      setPopup({ title: "Intervallo troppo ampio", message: "Puoi impostare fino a 31 giorni per volta.", variant: "warning" }); return;
    }
    const slotStart = mode === "hour" ? start : workStart;
    const slotEnd = mode === "hour" ? end : workEnd;
    if (mins(slotEnd) <= mins(slotStart)) {
      setPopup({ title: "Orario non valido", message: "L'ora finale deve essere successiva all'ora iniziale.", variant: "warning" }); return;
    }
    const proposed = Array.from({ length }, (_, n) => {
      const date = addDays(firstDay, n);
      return { startAt: localISO(date, slotStart), endAt: localISO(date, slotEnd) };
    });
    setBusy(true);
    try {
      await http.post("/transporter/slots/bulk", { slots: proposed }, { headers: await headers() });
      await reload();
      setModalOpen(false);
      setPopup({ title: "Disponibilità salvata", message: `${length} ${length === 1 ? "giornata aggiornata" : "giornate aggiornate"} nel calendario.`, variant: "success" });
    } catch (e: any) { setPopup({ title: "Disponibilità non salvata", message: e?.response?.data?.error || e.message, variant: "error" }); }
    finally { setBusy(false); }
  }
  async function removeSlot(slotId: number) {
    setBusy(true);
    try {
      await http.delete(`/transporter/slots/${slotId}`, { headers: await headers() });
      await reload();
      setPopup({ title: "Slot rimosso", message: "La disponibilità è stata eliminata.", variant: "success" });
    } catch (e: any) { setPopup({ title: "Impossibile rimuovere lo slot", message: e?.response?.data?.error || e.message, variant: "error" }); }
    finally { setBusy(false); }
  }

  if (loading) return <div className="inspector-workshop-loading">Caricamento area trasportatore...</div>;
  if (!profile || !form) return <div className="card"><div className="card-body">Profilo trasportatore non disponibile. Completa prima la registrazione.</div></div>;
  return <main className="inspector-workshop-page transporter-workshop-page">
    <div className="inspector-workshop-hero">
      <div>
        <div className="inspector-workshop-kicker"><span />AREA TRASPORTATORE</div>
        <h1>La mia attività</h1>
        <p>Gestisci sede, raggio operativo e calendario. ASCARI propone le richieste quando entrambi gli indirizzi sono coperti dal tuo raggio.</p>
      </div>
      <div className="inspector-workshop-hero-card">
        <span>LA TUA DISPONIBILITÀ</span>
        <strong>{slots.filter(s => s.isAvailable && new Date(s.endAt) >= new Date()).length} fasce future</strong>
        <p>{requests.filter(r => r.candidateStatus === "ACCEPTED" && !["COMPLETED", "CANCELLED"].includes(r.status)).length} trasporti assegnati da gestire</p>
      </div>
    </div>
    <section className="inspector-workshop-card transporter-workshop-profile">
      <div className="inspector-workshop-card-head"><div><span className="inspector-workshop-card-badge">PROFILO</span><h2>Profilo operativo</h2></div></div>
      <div className="inspector-workshop-form-grid">
        {([
          ["businessName", "Nome attività"], ["city", "Città"], ["address", "Indirizzo sede"],
          ["email", "Email"], ["phone", "Telefono"],
        ] as [keyof Profile, string][]).map(([key, label]) => <label className="inspector-workshop-field" key={key}>
          <span>{label}</span><input className="input inspector-workshop-input" value={String(form[key] || "")}
            onChange={e => setForm(prev => prev ? { ...prev, [key]: e.target.value } : prev)} />
        </label>)}
        <label className="inspector-workshop-field"><span>Raggio operativo (km)</span>
          <input className="input inspector-workshop-input" type="number" min={5} max={500} value={form.radiusKm}
            onChange={e => setForm(prev => prev ? { ...prev, radiusKm: Number(e.target.value) } : prev)} />
        </label>
        <label className="inspector-workshop-field"><span>Inizio lavoro</span>
          <input className="input inspector-workshop-input" type="time" value={workStart} onChange={e => setWorkStart(e.target.value)} />
        </label>
        <label className="inspector-workshop-field"><span>Fine lavoro</span>
          <input className="input inspector-workshop-input" type="time" value={workEnd} onChange={e => setWorkEnd(e.target.value)} />
        </label>
      </div>
      <div className="inspector-workshop-actions" style={{ marginTop: 18 }}>
        <button className="btn inspector-workshop-save" disabled={busy} onClick={saveProfile}>{busy ? "Salvataggio..." : "Salva dati attività"}</button>
      </div>
    </section>

    <section className="inspector-workshop-card inspector-workshop-calendar-card transporter-workshop-calendar-card" style={{ marginTop: 22 }}>
      <div className="inspector-workshop-calendar-head">
        <div><span className="inspector-workshop-card-badge">CALENDARIO</span>
          <h2>Disponibilità trasporti</h2>
          <p>Tocca una data per aggiungere una fascia oraria, un giorno o più giorni. Tocca uno slot libero per rimuoverlo; le prenotazioni confermate rimangono visibili.</p>
        </div>
        <div className="inspector-workshop-legend">
          <span><i className="legend-available" />Disponibile</span>
          <span><i className="legend-confirmed" style={{ background: "#3b82f6" }} />Prenotato</span>
        </div>
      </div>
      <div className="calendar-wrap inspector-workshop-calendar-wrap">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView="dayGridMonth" locale={itLocale} firstDay={1}
          headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek,timeGridDay" }}
          buttonText={{ today: "Oggi", month: "Mese", week: "Settimana", day: "Giorno" }}
          height="auto" events={events} nowIndicator={true}
          dateClick={info => openDay(info.date)}
          eventClick={info => {
            const { kind, slotId } = info.event.extendedProps;
            if (kind === "BOOKING") { nav("/transporter"); return; }
            if (kind === "SLOT") setPopup({
              title: "Rimuovere questa disponibilità?", message: "Il periodo selezionato non sarà più proposto per nuovi trasporti.",
              variant: "warning", confirmText: "Rimuovi", cancelText: "Annulla",
              onConfirm: () => { setPopup(null); void removeSlot(Number(slotId)); },
            });
          }}
        />
      </div>
      <div className="inspector-workshop-tip"><strong>Nota</strong><span>Le prenotazioni sono indicate per giornata perché al momento la richiesta trasporto non prevede una durata oraria. Le fasce verdi mostrano gli orari effettivamente disponibili.</span></div>
    </section>

    {modalOpen && createPortal(<div className="modal-backdrop inspector-workshop-modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card inspector-workshop-modal-card">
        <div className="modal-title inspector-workshop-modal-title">
          <div><span className="inspector-workshop-card-badge">NUOVA DISPONIBILITÀ</span><h3>Calendario trasportatore</h3></div>
          <button className="icon-btn" onClick={() => setModalOpen(false)} aria-label="Chiudi">✕</button>
        </div>
        <div className="inspector-workshop-selected-day"><span>Giorno selezionato</span><strong>{new Date(`${day}T12:00:00`).toLocaleDateString("it-IT")}</strong></div>
        <div className="inspector-workshop-availability-modes" role="group" aria-label="Modalità disponibilità">
          {([ ["hour", "Fascia oraria"], ["day", "Giorno intero"], ["multi", "Più giorni"] ] as [Mode, string][]).map(([key, label]) =>
            <button key={key} type="button" className={mode === key ? "active" : ""} onClick={() => setMode(key)}>{label}</button>)}
        </div>
        {mode === "hour" ? <div className="modal-grid inspector-workshop-modal-grid">
          <label className="inspector-workshop-field"><span>Inizio</span><input className="input" type="time" value={start} onChange={e => setStart(e.target.value)} /></label>
          <label className="inspector-workshop-field"><span>Fine</span><input className="input" type="time" value={end} onChange={e => setEnd(e.target.value)} /></label>
        </div> : <div className="inspector-workshop-mode-summary">
          <strong>{mode === "day" ? "Disponibile per la giornata" : "Disponibilità per più giorni"}</strong>
          <span>Orario: {workStart}–{workEnd}</span>
          {mode === "multi" && <label className="inspector-workshop-field"><span>Fino al giorno (massimo 31 giorni)</span>
            <input className="input" type="date" min={day} max={addDays(day, 30)} value={endDay} onChange={e => setEndDay(e.target.value)} />
          </label>}
        </div>}
        <div className="modal-actions inspector-workshop-modal-actions">
          <button className="btn" disabled={busy} onClick={createAvailability}>{busy ? "Salvataggio..." : "Salva disponibilità"}</button>
          <button className="btn secondary" disabled={busy} onClick={() => setModalOpen(false)}>Annulla</button>
        </div>
      </div>
    </div>, document.body)}
    {popup && <AscariPopup title={popup.title} message={popup.message} variant={popup.variant}
      confirmText={popup.confirmText || "Chiudi"} cancelText={popup.cancelText}
      onClose={() => setPopup(null)} onCancel={() => setPopup(null)} onConfirm={popup.onConfirm} />}
  </main>;
}
