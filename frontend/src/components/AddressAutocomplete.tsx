import React, { useEffect, useRef, useState } from "react";

type MapboxFeature = {
  id: string;
  place_name: string;
  center?: [number, number];
  context?: { id: string; text: string }[];
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSelect: (payload: { locationText: string; city?: string; latitude?: number; longitude?: number }) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
};

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

export default function AddressAutocomplete({
  value, onChange, onSelect, placeholder = "Indirizzo (es. Via Roma 10)", disabled = false, className = "",
}: Props) {
  const [items, setItems] = useState<MapboxFeature[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const lastSelectedRef = useRef("");

  useEffect(() => {
    if (disabled || value === lastSelectedRef.current || value.trim().length < 3 || !MAPBOX_TOKEN) {
      setItems([]); setOpen(false); setLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        setLoading(true); setError("");
        const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(value.trim())}.json`);
        for (const [k, v] of Object.entries({ access_token: MAPBOX_TOKEN, autocomplete: "true", limit: "5", language: "it", country: "it", types: "address,place,locality" })) url.searchParams.set(k, v);
        const response = await fetch(url.toString(), { signal: controller.signal });
        if (!response.ok) throw new Error("Servizio indirizzi non disponibile");
        const result = await response.json();
        const next: MapboxFeature[] = Array.isArray(result?.features) ? result.features : [];
        setItems(next); setOpen(true);
      } catch (e: any) {
        if (e?.name !== "AbortError") { setItems([]); setOpen(true); setError("Impossibile caricare i suggerimenti. Riprova."); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [value, disabled]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div ref={wrapperRef} style={{ position: "relative", width: "100%" }}>
      <input
        className={["input", className].filter(Boolean).join(" ")}
        autoComplete="off" aria-autocomplete="list" aria-expanded={open}
        placeholder={placeholder} value={value} disabled={disabled}
        onChange={(e) => { lastSelectedRef.current = ""; onChange(e.target.value); setOpen(true); }}
        onFocus={() => { if (items.length && value !== lastSelectedRef.current) setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
      />
      {open && (
        <div role="listbox" style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0,
          zIndex: 10020, background: "#151922", border: "1px solid rgba(255,255,255,.15)",
          borderRadius: 12, boxShadow: "0 18px 40px rgba(0,0,0,.45)", overflow: "hidden", maxHeight: 250, overflowY: "auto" }}>
          {loading && <div style={{ padding: 12, color: "#cbd5e1" }}>Cerco suggerimenti...</div>}
          {!loading && error && <div style={{ padding: 12, color: "#fca5a5" }}>{error}</div>}
          {!loading && !error && items.length === 0 && <div style={{ padding: 12, color: "#cbd5e1" }}>Nessun indirizzo trovato</div>}
          {!loading && items.map((item) => (
            <button type="button" role="option" aria-selected={false} key={item.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                lastSelectedRef.current = item.place_name;
                onChange(item.place_name);
                const ctx = item.context || [];
                const city = ["place", "locality", "district", "region"].map(prefix => ctx.find(c => c.id.startsWith(prefix))?.text).find(Boolean);
                onSelect({ locationText: item.place_name, city, latitude: item.center?.[1], longitude: item.center?.[0] });
                setItems([]); setOpen(false);
              }}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "12px 14px", border: "none",
                borderBottom: "1px solid rgba(255,255,255,.06)", background: "transparent", color: "#fff", cursor: "pointer" }}>
              📍 {item.place_name}
            </button>
          ))}
        </div>
      )}
      {!MAPBOX_TOKEN && <small style={{ color: "#fca5a5" }}>Imposta VITE_MAPBOX_TOKEN nel frontend per attivare i suggerimenti.</small>}
    </div>
  );
}
