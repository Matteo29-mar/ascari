# ASCARI - Migliorie chat, garage, documenti e resoconti

Data: 14/10/2026
Archivio originale: `ascariimprovement.zip`

## 1. Chat - scroll automatico e prestazioni
**File:** `frontend/src/pages/Chat.tsx`, `frontend/src/styles.css`

- Eliminato lo `scrollIntoView()` lanciato a ogni caricamento della chat (prima: ogni 3 secondi), che poteva trascinare verso il basso l'intera pagina.
- Lo scroll automatico agisce esclusivamente sul contenitore dei messaggi tramite `scrollTop`.
- Si scorre in fondo all'apertura della chat, dopo un messaggio inviato, oppure quando arriva un nuovo messaggio mentre l'utente è vicino al fondo.
- Se l'utente sta leggendo messaggi precedenti, rimane nella posizione scelta.
- Polling da 3 a 5 secondi, seriale e sospeso quando la scheda è nascosta.
- Evitati aggiornamenti React identici di messaggi e metadati chat.
- Evitate notifiche di refresh del badge per ogni polling senza nuovi messaggi.
- Evitato che risposte vecchie di rete sovrascrivano dati più recenti dopo un cambio chat.

## 2. My Garage - pulsanti delle card
**File:** `frontend/src/pages/MyGarage.tsx`, `frontend/src/components/LikeButton.tsx`, `frontend/src/styles.css`

- Pulsanti nelle card di proprietà e preferiti con layout flex, spaziature uniformi, altezze minime e affordance hover/focus.
- `Dettaglio modello` reso più evidente e con icona di navigazione.
- Cuore 'preferiti' più coerente con il design, con area cliccabile da 44px, accessibilità (`aria-label`/`aria-pressed`).
- Rimossi gli stili globali ripetuti dentro ciascun `LikeButton`, spostandoli nel CSS condiviso.
- Immagini sotto la prima riga caricate in lazy loading con decoding asincrono.

## 3. Solo trasportatori - voce e pagina Documenti
**File:** `frontend/src/main.tsx`

- Eliminata la voce Documenti dalla navigazione standard di venditori e concessionari.
- Voce Documenti mantenuta nel menu del trasportatore.
- Percorso `/transporter/documents` protetto lato UI dal controllo di ruolo `TRASPORTATORE`.
- Vecchio URL `/transport-documents` reindirizzato al percorso protetto.
- ATTENZIONE: le API backend di condivisione documenti NON sono state modificate: venditore/acquirente coinvolti in una pratica possono ancora accedere ai dati autorizzati tramite le API, secondo la logica precedente. La modifica riguarda menu e pagina dedicata, non la revoca della condivisione documentale.

## 4. Periziatore - bottoni archivio resoconti
**File:** `frontend/src/pages/InspectorReport.tsx`, `frontend/src/styles.css`

- Pulsanti Dettaglio, PDF, Richiedi cashout ed Elimina disposti in griglia ordinata a due colonne, con gap regolari.
- Pulsanti a larghezza piena della propria cella, testo adattabile senza overflow e altezza minima 44px.
- Griglia a una colonna sui display molto stretti; Elimina con stile di pericolo distinto.
- Immagini archivio con lazy loading e decoding asincrono.

## 5. Badge chat nella navigazione
**File:** `frontend/src/main.tsx`

- Il polling dei messaggi non letti non gira più mentre la scheda è nascosta; aggiornamento immediato quando l'utente torna sulla pagina.

## Come verificare

**Nota:** lo ZIP sorgente ricevuto non include `frontend/package.json`, `frontend/node_modules` né l'infrastruttura completa per una build eseguibile in questo ambiente. Pertanto sono stati verificati la sintassi TSX/JSX e il parsing CSS, ma NON una build Vite completa né test end-to-end nel browser.

Nel proprio repository completo:

```bash
cd frontend
npm install                 # solo se mancano già le dipendenze
npm run dev
# dopo il test locale
npm run build
```

### Test manuali
1. Aprire `/chat/39`, restare immobili 20 secondi: la pagina non deve scendere da sola.
2. Scrivere un messaggio: deve scorrere il solo riquadro messaggi verso il fondo.
3. Scorrere in alto nella cronologia e attendere un messaggio in ingresso: non deve riportare forzatamente al fondo.
4. Aprire chat anche come periziatore e trasportatore; verificare lo stesso comportamento.
5. Controllare `/my-garage` su desktop e su schermi mobili (375px e 320px), verificando pulsanti e preferiti.
6. Entrare come venditore/concessionario: Documenti non deve comparire e l'URL `/transporter/documents` deve reindirizzare a `/cars`.
7. Entrare come trasportatore: Documenti deve comparire e aprirsi correttamente.
8. In `/inspector/report` verificare layout e funzionalità dei quattro pulsanti a più larghezze (320px, 375px, 768px, desktop).
9. Provare `npm run build` con la versione completa del progetto e verificare il risultato.

## Database e backend
Nessun file backend, schema Prisma o migration modificato. Nessuna migrazione Prisma necessaria.
