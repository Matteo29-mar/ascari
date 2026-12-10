import React from 'react';
import arveIcon from '../../assets/arve-icon.jpeg';
import type { ArvePricingAnalysis } from '../../types/arve';
import ArveBadge from './ArveBadge';
import ArvePriceCard from './ArvePriceCard';
import './arve.css';

type Props = {
  analysis: ArvePricingAnalysis;
  busy?: boolean;
  error?: string | null;
  onAccept: () => void;
  onKeepOriginal: () => void;
};

function formatEuro(value: number) {
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(value);
}

function pricePosition(value: number, analysis: ArvePricingAnalysis) {
  if (value > analysis.marketMax) {
    return { label: 'Sopra mercato', tone: 'high' };
  }

  if (value < analysis.marketMin) {
    return { label: 'Sotto mercato', tone: 'low' };
  }

  const distance =
    Math.abs(value - analysis.democraticPrice) /
    Math.max(1, analysis.democraticPrice);

  if (distance <= 0.05) {
    return { label: 'In linea', tone: 'ok' };
  }

  return { label: 'In fascia', tone: 'range' };
}

export default function ArvePricingModal({
  analysis,
  busy = false,
  error,
  onAccept,
  onKeepOriginal,
}: Props) {
  const confidence = Math.round(analysis.confidence * 100);

  return (
    <div className="arve-overlay" role="dialog" aria-modal="true" aria-labelledby="arve-title">
      <section className="arve-modal">
        <header className="arve-modal__header">
          <img src={arveIcon} alt="ARVE" className="arve-modal__icon" />
          <div>
            <span className="arve-kicker">Automotive Real Value Engine</span>
            <h2 id="arve-title">Scegli i prezzi per la tua card</h2>
            <p>
              Puoi applicare i tre prezzi ARVE di vendita oppure mantenere i tre prezzi che hai inserito. Il prezzo di ritiro concessionario è separato e non viene mostrato come prezzo di vendita.
            </p>
          </div>
        </header>

        <ArveBadge
          sourceType={analysis.sourceType}
          matches={analysis.privateMatchesCount}
          marketReferences={analysis.marketReferenceMatchesCount}
          dealerReferences={analysis.dealerReferenceMatchesCount}
        />

        <div className="arve-price-group-label">Prezzi visibili ai privati</div>
        <div className="arve-price-list">
          <ArvePriceCard
            eyebrow="Vendita immediata"
            title="Prezzo rapido"
            description="Il valore più aggressivo per favorire una vendita rapida sul mercato privato."
            price={analysis.quickSalePrice}
            tone="quick"
          />
          <ArvePriceCard
            eyebrow="Minimo consigliato"
            title="Prezzo di riserva"
            description="La soglia prudente sotto la quale ARVE sconsiglia di scendere."
            price={analysis.reservePrice}
            tone="reserve"
          />
          <ArvePriceCard
            eyebrow="Valore equilibrato"
            title="Prezzo di vendita democratico"
            description="Il prezzo centrale suggerito per la vendita a un privato."
            price={analysis.democraticPrice}
            tone="democratic"
          />
        </div>

        <div className="arve-price-group-label arve-price-group-label--dealer">
          Prezzo visibile ai concessionari
        </div>
        <div className="arve-price-list">
          <ArvePriceCard
            eyebrow="Ritiro concessionario"
            title="Prezzo ARVE Dealer"
            description="Valore di ritiro stimato con il dataset dealer. È usato dal calcolatore ARVE, non come prezzo di vendita della card."
            price={analysis.dealerPurchasePrice}
            tone="dealer"
          />
        </div>

        <div className="arve-original-prices">
          <div className="arve-original-prices__title">
            <strong>I prezzi che hai inserito</strong>
            <span>Confronto con la fascia ARVE</span>
          </div>
          {[
            ['Prezzo 1', analysis.originalOfferPrice1],
            ['Prezzo 2', analysis.originalOfferPrice2],
            ['Prezzo 3', analysis.originalOfferPrice3],
          ].map(([label, rawValue]) => {
            const value = Number(rawValue);
            const position = pricePosition(value, analysis);

            return (
              <div className="arve-original-price-row" key={String(label)}>
                <span>{label}</span>
                <strong>{formatEuro(value)}</strong>
                <em className={`arve-price-position arve-price-position--${position.tone}`}>
                  {position.label}
                </em>
              </div>
            );
          })}
        </div>

        <div className="arve-explanation">
          <p>{analysis.message}</p>
          <div className="arve-metrics">
            <span>
              Fascia stimata <strong>{formatEuro(analysis.marketMin)} – {formatEuro(analysis.marketMax)}</strong>
            </span>
            <span>
              Affidabilità <strong>{confidence}%</strong>
            </span>
            <span>
              Livello prove <strong>{analysis.evidenceLevel}/4</strong>
            </span>
            <span>
              Qualità base prezzi privati <strong>{Math.round((analysis.marketReferenceQuality || 0) * 100)}%</strong>
            </span>
            <span>
              Fascia ritiro dealer <strong>{formatEuro(analysis.dealerMarketMin)} – {formatEuro(analysis.dealerMarketMax)}</strong>
            </span>
            <span>
              Affidabilità dealer <strong>{Math.round((analysis.dealerConfidence || 0) * 100)}%</strong>
            </span>
            <span>
              Qualità base dealer <strong>{Math.round((analysis.dealerReferenceQuality || 0) * 100)}%</strong>
            </span>
          </div>
        </div>

        {error && <div className="arve-error">{error}</div>}

        <footer className="arve-modal__actions">
          <button
            type="button"
            className="btn secondary"
            onClick={onKeepOriginal}
            disabled={busy}
          >
            Mantieni i miei prezzi
          </button>
          <button type="button" className="btn arve-primary" onClick={onAccept} disabled={busy}>
            {busy ? 'Salvataggio…' : 'Usa i prezzi ARVE'}
          </button>
        </footer>

        <small className="arve-disclaimer">
          ARVE fornisce una stima, non garantisce il prezzo finale né il tempo di vendita.
        </small>
      </section>
    </div>
  );
}
