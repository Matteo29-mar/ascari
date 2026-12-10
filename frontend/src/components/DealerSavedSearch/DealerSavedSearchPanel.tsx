import { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  createDealerSavedSearch,
  deleteDealerSavedSearch,
  getDealerSavedSearches,
} from "../../api";

type SearchFilters = {
  brands: string[];
  models: string[];
  fuelTypes: string[];
  transmissions: string[];
  yearMin?: number;
  yearMax?: number;
  mileageMin?: number;
  mileageMax?: number;
  horsepowerMin?: number;
  horsepowerMax?: number;
  priceMin?: number;
  priceMax?: number;
};

type SavedSearch = SearchFilters & {
  id: string;
  name: string;
  radiusKm: number;
  notificationsEnabled: boolean;
  _count?: { matches?: number };
};

export default function DealerSavedSearchPanel({
  filters,
  radiusKm,
  onOpenSearch,
}: {
  filters: SearchFilters;
  radiusKm: number;
  onOpenSearch: (id: string) => void;
}) {
  const { getToken } = useAuth();
  const [name, setName] = useState("");
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      setLoading(true);
      setError(null);
      const token = await getToken();
      if (!token) return;
      const data = await getDealerSavedSearches(token);
      setSearches(Array.isArray(data?.searches) ? data.searches : []);
    } catch (e: any) {
      setError(e?.response?.data?.error || e?.message || "Impossibile caricare le ricerche salvate.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function defaultName() {
    const pieces = [filters.brands?.[0], filters.models?.[0]].filter(Boolean);
    return pieces.length ? pieces.join(" ") : "Ricerca personalizzata";
  }

  async function save() {
    try {
      setSaving(true);
      setError(null);
      const token = await getToken();
      if (!token) return;

      await createDealerSavedSearch(
        {
          ...filters,
          name: name.trim() || defaultName(),
          radiusKm,
          notificationsEnabled: true,
        },
        token
      );
      setName("");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || e?.message || "Impossibile salvare la ricerca.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    try {
      const token = await getToken();
      if (!token) return;
      await deleteDealerSavedSearch(id, token);
      setSearches((current) => current.filter((item) => item.id !== id));
    } catch (e: any) {
      setError(e?.response?.data?.error || e?.message || "Impossibile eliminare la ricerca.");
    }
  }

  return (
    <section className="dealer-saved-search-panel">
      <div className="dealer-saved-search-heading">
        <div>
          <span className="tag">Premium</span>
          <h3>Ricerche concessionaria</h3>
          <p className="muted">
            Salva i filtri applicati. ASCARI usa la sede della concessionaria come centro del raggio e invia una email quando una nuova auto privata corrisponde.
          </p>
        </div>
      </div>

      <div className="dealer-saved-search-create">
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome ricerca, es. Ferrari 458"
          maxLength={120}
        />
        <div className="dealer-saved-search-summary">
          <strong>{radiusKm} km dalla sede</strong>
          <span>
            {filters.brands.length ? filters.brands.join(", ") : "Tutte le marche"}
            {filters.models.length ? ` · ${filters.models.join(", ")}` : ""}
            {filters.priceMax != null ? ` · max €${filters.priceMax.toLocaleString("it-IT")}` : ""}
            {filters.mileageMax != null ? ` · max ${filters.mileageMax.toLocaleString("it-IT")} km` : ""}
          </span>
        </div>
        <button className="btn" type="button" onClick={save} disabled={saving}>
          {saving ? "Salvataggio…" : "Salva ricerca + email"}
        </button>
      </div>

      {error && <p style={{ color: "var(--danger)", marginBottom: 0 }}>{error}</p>}

      <div className="dealer-saved-search-list">
        {loading ? (
          <span className="muted">Caricamento ricerche…</span>
        ) : searches.length === 0 ? (
          <span className="muted">Non hai ancora ricerche Premium salvate.</span>
        ) : (
          searches.map((search) => (
            <div className="dealer-saved-search-item" key={search.id}>
              <button type="button" className="dealer-saved-search-open" onClick={() => onOpenSearch(search.id)}>
                <strong>{search.name}</strong>
                <span>
                  {search.radiusKm} km
                  {search.brands?.length ? ` · ${search.brands.join(", ")}` : ""}
                  {search.models?.length ? ` · ${search.models.join(", ")}` : ""}
                  {search.priceMax != null ? ` · max €${Number(search.priceMax).toLocaleString("it-IT")}` : ""}
                </span>
              </button>
              <button type="button" className="btn secondary" onClick={() => remove(search.id)}>
                Elimina
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
