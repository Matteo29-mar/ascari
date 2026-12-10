import { useEffect, useState } from "react";

type Props = {
  busy: boolean;
  onSave: (file: File) => Promise<void>;
};

export default function InspectionPdfUpload({ busy, onSave }: Props) {
  const [draft, setDraft] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft.url); }, [draft]);

  function select(file?: File) {
    if (!file) return;
    if ((file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) || file.size === 0 || file.size > 15 * 1024 * 1024) {
      setError("Seleziona un PDF non vuoto, fino a 15 MB.");
      return;
    }
    setError("");
    setDraft({ file, url: URL.createObjectURL(file) });
  }

  return (
    <div className="inspection-file-picker">
      {draft ? (
        <>
          <span className="inspection-file-name">{draft.file.name}</span>
          <div className="inspection-quote-actions">
            <a className="btn secondary" href={draft.url} target="_blank" rel="noopener noreferrer">Anteprima</a>
            <button className="btn secondary" type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Elimina</button>
            <button className="btn" type="button" disabled={busy} onClick={() => onSave(draft.file)}>Salva report</button>
          </div>
        </>
      ) : (
        <label className="btn secondary inspection-file-label">Carica PDF
          <input type="file" accept=".pdf,application/pdf" disabled={busy} aria-label="Carica PDF"
            onChange={e => { select(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
