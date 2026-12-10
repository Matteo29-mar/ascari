# ASCARI - Modulo Trasportatore

## Funzioni aggiunte
- Nuovo ruolo Clerk `TRASPORTATORE` e registrazione dedicata.
- Profilo trasportatore con sede, contatti, raggio operativo, orario e stato attivo.
- Calendario/disponibilità tramite `TransporterSlot`.
- Switch Trasporto nella configurazione pagamento della vendita.
- Tariffa trasporto salvata sulla singola vendita/pagamento per non cambiare retroattivamente.
- Tariffa piattaforma configurabile tramite `PlatformSetting` (`TRANSPORT_FEE_EUR`), fallback 150 EUR.
- Prenotazione trasporto dalla chat dopo pagamento: indirizzo A, indirizzo B, data.
- Matching: il trasportatore è candidato solo se A e B sono entrambi entro `radiusKm` e possiede disponibilità nella giornata.
- Più candidati possono ricevere la richiesta; il primo che accetta viene assegnato e gli altri scadono.
- Chat dedicata trasportatore <-> richiedente creata all'accettazione.
- Stati trasporto: MATCHING, ACCEPTED, IN_PROGRESS, DELIVERED, COMPLETED, CANCELLED.
- Documenti trasporto condivisi tra trasportatore, venditore e compratore, caricati su S3.
- Stripe Connect cashout del compenso dopo `COMPLETED`.
- Area trasportatore: Trasporti ricevuti, La mia attività, Chat, Documenti, Resoconto.
- Sezione Documenti disponibile anche agli utenti standard venditore/compratore.

## Prisma locale
Dalla cartella `backend`:

```bash
npx prisma format
npx prisma generate
npx prisma migrate dev --name add_transporter
```

Per impostare/modificare la tariffa trasporto:

```bash
npx ts-node scripts/setTransportFee.ts 150
# esempio futuro
npx ts-node scripts/setTransportFee.ts 170
```

Se il progetto usa `tsx` al posto di `ts-node`:

```bash
npx tsx scripts/setTransportFee.ts 150
```

## Avvio locale
Database/Docker come nel progetto esistente, poi:

```bash
# backend
cd backend
npm install
npx prisma generate
npm run dev

# frontend, altro terminale
cd frontend
npm install
npm run dev
```

Variabili già usate dal modulo:
- `DATABASE_URL`
- `MAPBOX_ACCESS_TOKEN`
- `AWS_REGION` / `AWS_DEFAULT_REGION`
- `ASCARI_CAR_IMAGES_BUCKET`
- `ASCARI_CAR_IMAGES_PUBLIC_BASE_URL`
- configurazione Stripe già esistente nel progetto

## AWS / test / produzione
Prima applicare lo schema al DB dell'ambiente usando la relativa `DATABASE_URL`:

```bash
cd backend
npm ci
npx prisma generate
npx prisma migrate deploy
```

Poi rebuild/restart del backend Docker/EC2 secondo il compose esistente:

```bash
docker compose build backend
docker compose up -d backend
docker compose logs -f backend
```

Frontend:

```bash
cd frontend
npm ci
npm run build
aws s3 sync dist/ s3://NOME_BUCKET_FRONTEND --delete
aws cloudfront create-invalidation --distribution-id ID_DISTRIBUZIONE --paths "/*"
```

Per cambiare tariffa su AWS, eseguire lo script nel backend/EC2 con la `DATABASE_URL` dell'ambiente, senza rebuild frontend:

```bash
npx ts-node scripts/setTransportFee.ts 150
```

## Nota migrazione
In produzione usare `prisma migrate deploy`, non `prisma migrate dev`. Il file di migrazione viene normalmente generato in locale con `migrate dev`, verificato e versionato su Git prima del deploy.
