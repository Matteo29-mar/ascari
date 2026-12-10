# Ascari: piani concessionario e Shop mensile

## Prezzi configurati dall'applicazione

| Piano | Prezzo ricorrente | Dispositivi inclusi | Token ARVE inclusi |
|---|---:|---:|---:|
| STARTER | 125 EUR/mese | 1 | 10/mese |
| MIDDLE | 225 EUR/mese | 3 | 50/mese |
| ADVANCED | 425 EUR/mese | 5 | 100/mese |

STARTER consente 50 auto attive. MIDDLE e ADVANCED consentono auto illimitate. Lo Shop vende pagamenti singoli: 1 dispositivo per 7,99 EUR; 10 token per 33 EUR; 20 token per 60 EUR; 30 token per 80 EUR. Ogni extra resta valido fino alla fine del mese solare di acquisto e non si rinnova.

## Configurazione Stripe

Ripetere i passaggi separatamente in modalità **Test** e **Live**. Gli ID prezzo Test e Live sono diversi.

1. In Stripe Dashboard creare o riutilizzare tre prodotti per gli abbonamenti concessionario: `Ascari Starter`, `Ascari Middle`, `Ascari Advanced`.
2. Per ciascun prodotto creare un prezzo ricorrente mensile in EUR: 125,00; 225,00; 425,00. Copiare i tre Price ID (`price_...`). Non modificare i vecchi Price: Stripe non consente di cambiare il loro importo e i clienti attivi possono conservarli finché non cambiano piano.
3. Creare quattro prodotti/prezzi di Shop con pagamento **una tantum** in EUR: `Dispositivo aggiuntivo` 7,99; `10 token ARVE` 33,00; `20 token ARVE` 60,00; `30 token ARVE` 80,00. Copiare i quattro Price ID.
4. Nelle variabili d'ambiente del backend impostare gli ID dei prezzi attuali:

   ```env
   STRIPE_DEALER_STARTER_PRICE_ID=price_...
   STRIPE_DEALER_MIDDLE_PRICE_ID=price_...
   STRIPE_DEALER_ADVANCED_PRICE_ID=price_...
   STRIPE_DEALER_ADDON_DEVICE_PRICE_ID=price_...
   STRIPE_DEALER_ADDON_TOKEN_10_PRICE_ID=price_...
   STRIPE_DEALER_ADDON_TOKEN_20_PRICE_ID=price_...
   STRIPE_DEALER_ADDON_TOKEN_30_PRICE_ID=price_...
   ```

5. Se devono restare riconosciuti vecchi abbonamenti, conservare i loro Price ID nelle variabili legacy, separandoli con virgole. Questi ID mantengono il riconoscimento del piano esistente; i nuovi importi vengono applicati quando il cliente passa a un nuovo prezzo.

   ```env
   STRIPE_DEALER_STARTER_LEGACY_PRICE_IDS=price_vecchio_starter
   STRIPE_DEALER_MIDDLE_LEGACY_PRICE_IDS=
   STRIPE_DEALER_ADVANCED_LEGACY_PRICE_IDS=price_vecchio_advanced
   ```

6. Nella pagina Stripe **Developers → Webhooks**, aggiungere o aggiornare l'endpoint backend già usato da Ascari:

   ```text
   https://<host-backend>/api/stripe/dealer-subscriptions/webhook
   ```

   Selezionare `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` e `customer.subscription.deleted`. L'endpoint elabora `checkout.session.completed` sia per gli abbonamenti sia per i pagamenti Shop.
7. Copiare il signing secret dell'endpoint (`whsec_...`) in `STRIPE_DEALER_SUBSCRIPTION_WEBHOOK_SECRET`. Impostare la chiave API Stripe della stessa modalità in `STRIPE_SECRET_KEY`. Non mettere questi valori nel frontend e non inserirli nel repository.
8. Per provare gli acquisti, completare prima un abbonamento Test: lo Shop è disponibile solo con abbonamento attivo e pagato. Verificare quindi acquisto, quantità, scadenza alla data di rinnovo e mancato rinnovo automatico. Ripetere la configurazione con i Price ID Live prima del rilascio.

Il backend verifica importo, valuta e ricorrenza di ciascun Price ID prima di creare il Checkout. Se una variabile manca o punta a un prezzo errato, il Checkout viene rifiutato con un errore di configurazione.

## Aggiornamento database

Dopo aver aggiornato il backend e prima di riavviarlo, applicare la nuova migration Prisma nell'ambiente di destinazione:

```bash
npx prisma migrate deploy
npx prisma generate
```

Il pacchetto applica le quote ARVE incluse per mese solare. I token inclusi vengono consumati prima dei pacchetti acquistati. I pacchetti extra e gli spazi dispositivo scadono a fine mese; quindi, ad esempio, 20 token acquistati a novembre non si sommano ai 10 inclusi a dicembre.

## Modello ARVE

Il backend usa `gpt-6-luna` come modello predefinito per ARVE. È possibile sovrascriverlo impostando `OPENAI_MODEL` nell'ambiente backend. La chiave resta in `OPENAI_API_KEY` e la visione in `OPENAI_VISION_ENABLED`.
