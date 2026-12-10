# Ascari – aggiornamento piani concessionario

## Configurazione Stripe

Usare la stessa modalità e lo stesso account Stripe usati oggi dalle subscription concessionario.

1. In Stripe Dashboard aprire i prodotti esistenti STARTER e ADVANCED (oppure crearli se mancanti).
2. Per ciascun prodotto creare un nuovo prezzo ricorrente: EUR, mensile, importo 200 EUR per STARTER e 400 EUR per ADVANCED.
3. Copiare i nuovi `price_...` negli environment del backend. Non inserire i vecchi Price ID nelle variabili dei prezzi correnti.
4. Copiare i Price ID precedenti nelle variabili legacy per mantenere riconoscibili le subscription già attive.
5. Lasciare attivo il webhook già usato da Ascari all'endpoint `/api/stripe/dealer-subscriptions/webhook`. Verificare che ascolti `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` e `customer.subscription.trial_will_end`.

Variabili backend:

```dotenv
STRIPE_DEALER_STARTER_PRICE_ID=price_nuovo_starter
STRIPE_DEALER_ADVANCED_PRICE_ID=price_nuovo_advanced
STRIPE_DEALER_STARTER_LEGACY_PRICE_IDS=price_starter_precedente
STRIPE_DEALER_ADVANCED_LEGACY_PRICE_IDS=price_advanced_precedente
```

Le variabili legacy accettano più ID separati da virgola. Se non vuoi mantenere gli abbonamenti precedenti, non impostarle: gli ID legacy non riconosciuti non ottengono i nuovi permessi Ascari. Prima di farlo, gestire o annullare le subscription precedenti per evitare doppie sottoscrizioni.

## Come funziona la prova

- I profili concessionario creati dopo il rilascio ricevono 60 giorni di prova, conteggiati dalla registrazione del profilo.
- STARTER è il livello provvisorio durante la prova. Il concessionario può selezionare STARTER o ADVANCED dalla pagina dei piani.
- Il Checkout Stripe raccoglie il metodo di pagamento e crea una subscription con `trial_end` impostato alla scadenza già registrata da Ascari. Non viene addebitato nulla durante i 60 giorni.
- Se il concessionario non completa la scelta, alla scadenza la prova passa a INACTIVE e Ascari lo reindirizza alla scelta del piano al successivo accesso.
- I profili già esistenti non ricevono automaticamente una nuova prova. Le colonne della migrazione restano vuote per i record esistenti.

## Comandi database e avvio

Dal progetto, applicare la migrazione sul database locale:

```bash
cd backend
npx prisma migrate deploy
npx prisma generate
```

Per sviluppo locale, avviare il backend con lo script già configurato nel `package.json` del progetto (normalmente `npm run dev`). Dopo aver impostato le variabili Stripe, riavviare il processo.

Su AWS, aggiornare le variabili nell'ambiente/container del backend, eseguire la migrazione una sola volta contro RDS e ricreare il servizio backend con la procedura Docker Compose già adottata dal progetto. Non eseguire `prisma migrate dev` sul database di produzione.
