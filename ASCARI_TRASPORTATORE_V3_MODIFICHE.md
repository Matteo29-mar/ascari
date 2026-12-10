# ASCARI - Trasportatore V3 (ottobre 2026)

Questa distribuzione contiene i sorgenti modificati a partire da `ascari-trasportatorev2.zip`.
L'archivio di origine non include `package.json`, `package-lock.json`, `.env` o i file di configurazione della build; applicare i sorgenti su una copia completa del progetto ASCARI.

## Funzioni implementate

1. **Prenotazione trasporto** (`frontend/src/pages/Chat.tsx`): autocomplete Mapbox per ritiro e consegna, coordinate da suggerimento selezionato e verifica dei campi. Il backend accetta coordinate valide e mantiene la geocodifica esistente per i client precedenti.
2. **Popup ASCARI** (`Chat.tsx`): esiti successo, nessuna corrispondenza, input incompleti ed errori con `AscariPopup` al posto degli alert della prenotazione.
3. **Documenti trasporto** (`TransportDocuments.tsx`, `backend/src/routes/transporter.ts`): scelta dall'elenco dei trasporti accessibili, classificazione ritiro/consegna/altro, limite upload 10 MB, archivio filtrabile e download autenticato. Nel pannello Trasporti ricevuti è disponibile l'accesso ai documenti della richiesta.
4. **Cashout** (`TransporterDashboard.tsx`, `backend/src/routes/transporter.ts`): la risposta delle richieste include lo stato cashout; bottone disabilitato se già trasferito o in verifica, aggiornamento stato dopo la richiesta. Si salva una prenotazione DB univoca prima della chiamata Stripe, con idempotency key Stripe. Se Stripe restituisce un errore ambiguo, il cashout rimane `REQUESTED` e deve essere riconciliato manualmente (non viene riprovato automaticamente).
5. **Calendario** (`TransporterWorkshop.tsx`, `frontend/src/styles.css`): FullCalendar come periziatore, viste mese/settimana/giorno, creazione disponibilità orarie / intera giornata / più giorni, prenotazioni accettate sul calendario, rimozione con popup di conferma e blocco backend su slot che coprono trasporti accettati.
6. **AddressAutocomplete** (`frontend/src/components/AddressAutocomplete.tsx`): gestione richieste Mapbox con debounce, abort delle ricerche obsolete, risultati dopo 3 caratteri ed eliminazione delle riaperture dopo la selezione.
7. **Validazioni** (`backend/src/routes/transporter.ts`): controllo sovrapposizione slot, creazione batch fino a 31 giorni, convalida della sequenza di stato dei trasporti e limitazione formati documentali.

### Stato del pagamento

`PAID` indica che Stripe ha creato un **transfer verso l'account Stripe Connect**. Non prova che Stripe abbia già effettuato un payout sul conto bancario del trasportatore. Lo stato `REQUESTED` dopo un timeout richiede un controllo Stripe/manuale prima di un eventuale intervento amministrativo.

### Attenzione: S3 privato per i documenti

Configurare sul **backend locale** e sul container **AWS EC2** la variabile:

```env
ASCARI_TRANSPORT_DOCUMENTS_BUCKET=nome-del-tuo-bucket-privato
```

Creare un bucket S3 *privato*, con Block Public Access abilitato, senza policy di lettura pubblica e preferibilmente crittografia server-side. La IAM role/utenza usata dal backend deve poter eseguire `s3:PutObject` e `s3:GetObject` sulla risorsa `arn:aws:s3:::NOME_BUCKET/transport/*`. Gli upload non partono finché la variabile non è configurata. I nuovi file vengono referenziati nel database tramite un URI interno `s3://...`, mai come URL pubblici; il frontend li scarica tramite endpoint autenticato. I vecchi file salvati nel bucket immagini restano accessibili tramite il nuovo endpoint, ma se il bucket immagini è pubblico devono essere migrati a bucket privato per revocarne l'accessibilità diretta.

### Mapbox

Verificare che la variabile Vite esistente sia configurata nel frontend:

```env
VITE_MAPBOX_TOKEN=pk_...
```

I campi di prenotazione richiedono la scelta di un indirizzo dai suggerimenti. Il token Mapbox deve consentire l'API di geocoding; verificare eventuali restrizioni sui domini.

### Comandi locale (nella checkout completa con package.json)

Backend:

```bash
cd backend
npm install
npx prisma generate
npm run dev
```

Frontend (in un secondo terminale):

```bash
cd frontend
npm install
npm run dev
```

**Nessuna modifica a `schema.prisma`: non è necessaria una migrazione Prisma per questa release.** Le tabelle cashout e documenti erano già presenti. Se l'ambiente non è aggiornato alle migrazioni precedenti, eseguire le migrazioni già esistenti con il normale processo del progetto (`npx prisma migrate deploy` su AWS).

### Comandi AWS (esempio, adattare la propria configurazione)

Sul server EC2, dopo aver distribuito i nuovi sorgenti e aggiunto la variabile d'ambiente al servizio backend:

```bash
# dalla directory con docker-compose.yml / compose.yaml
# verificare i nomi reali dei servizi prima di eseguire:
docker compose config --services
docker compose up -d --build backend
docker compose logs -f --tail=100 backend
```

Per il frontend compilare dal progetto completo, quindi caricare `dist/` su S3 e invalidare CloudFront usando i nomi reali:

```bash
cd frontend
npm run build
aws s3 sync dist/ s3://TUO_BUCKET_FRONTEND/ --delete
aws cloudfront create-invalidation --distribution-id TUA_DISTRIBUTION --paths '/*'
```

### Verifiche manuali consigliate

- Da Chat: selezionare due suggerimenti Mapbox e una data, controllare popup ASCARI e risultato matching.
- Selezionare trasporto nella pagina Documenti; caricare un PDF e una foto, scaricare come utente autorizzato e verificare che un altro account non possa recuperare il file.
- Impostare disponibilità giorno, più giorni, intervallo; verificare che le sovrapposizioni siano rifiutate e che gli slot contenenti un incarico confermato non si possano rimuovere.
- Eseguire cashout in **modalità Stripe di test** e verificare `PAID`, refresh, bottone disabilitato, singolo transfer. Testare concorrenza e timeout; i casi `REQUESTED` residui richiedono riconciliazione manuale.
- Testare responsive smartphone per dashboard e calendario.

## Limitazioni e dettagli

- Il sistema prenota il trasporto per **giornata**, non per ora/durata di viaggio. Nel calendario gli incarichi sono quindi mostrati come eventi giornalieri; non è stato inventato uno slot orario di viaggio.
- La verifica dell'ora esatta di disponibilità per il matching rimane quella preesistente basata sulla data. È necessaria un'estensione separata del modello `TransportRequest` per assegnare orario di partenza e durata.
- Per il download sicuro è necessario che lo storage dei nuovi documenti sia effettivamente privato; il solo endpoint autorizzato non rende privati i vecchi oggetti se esposti da una policy pubblica del bucket immagini.
- Non sono state eseguite migrazioni, collegamenti a Stripe, chiamate ad AWS o test end-to-end su un database reale in questa sessione.
