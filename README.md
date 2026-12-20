# Društvene mreže (Druško)

Aplikacija za organizaciju druženja: događaji, grupe, glasanje, komentari i obavijesti.

- **backend/**: Node.js + Express + PostgreSQL (port 5000)
- **client/**: React + Vite + Tailwind (port 5173)
- **schema.sql**: cijela shema baze

## Preduvjeti

- Node.js 20 ili noviji
- PostgreSQL 15 ili noviji (razvijeno na 18) s ekstenzijom `citext` (dolazi s PostgreSQL-om)

## 1. Baza podataka

Shema je namijenjena **praznoj bazi**. Ako baza već postoji, obriši je ili stvori novu.

### Preko pgAdmina

1. Desni klik na **Databases → Create → Database…**
2. Naziv `drustvene_mreze`, a na kartici **Definition** postavi Encoding `UTF8`, Template `template0`, Collation i Character type `C`.
3. Desni klik na novu bazu → **Query Tool** → otvori `schema.sql` (ikona mape) → pokreni (F5).

### Preko psql-a

```powershell
psql -U postgres -c "CREATE DATABASE drustvene_mreze ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'"
psql -U postgres -d drustvene_mreze -f schema.sql
```

`CREATE EXTENSION citext` u shemi traži dovoljne ovlasti (superuser, npr. `postgres`).

## 2. Backend

```powershell
cd backend
npm install
copy .env.example .env
```

U `backend/.env` postavi:

| Varijabla | Opis |
|---|---|
| `DATABASE_URL` | npr. `postgresql://postgres:LOZINKA@localhost:5432/drustvene_mreze` |
| `JWT_SECRET` | dugi nasumični niz (npr. `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
| `JWT_EXPIRES_IN` | trajanje prijave, zadano `7d` |
| `PORT` | zadano `5000` |
| `NODE_ENV` | `development` ili `production` (u produkciji se za bazu uključuje SSL) |

Google prijava (opcionalno): u Google Cloud Console stvori OAuth Client ID (Web) i postavi `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `BACKEND_URL` i `CLIENT_URL`. Authorized redirect URI mora biti `{BACKEND_URL}/auth/google/callback`. Bez ovih varijabli radi samo prijava e-mailom i lozinkom. Postojeća baza treba migraciju: `psql -d drustvene_mreze -f migrations/001_google_id.sql`.

Pokretanje:

```powershell
npm run dev     # s automatskim restartom (nodemon)
npm start       # bez restarta
```

Provjera: `http://localhost:5000/api/health` treba vratiti `{"ok":true}`.

## 3. Frontend

```powershell
cd client
npm install
```

U `client/.env` postavi adresu backenda:

```
VITE_API_URL=http://localhost:5000
```

Pokretanje:

```powershell
npm run dev       # razvojni poslužitelj na http://localhost:5173
npm run build     # produkcijski build u client/dist
npm run preview   # lokalni pregled builda
```

Nakon izmjene `.env` datoteke Vite treba restartati.

## Pristup s mobitela (ista Wi-Fi mreža)

1. Saznaj IP računala (`ipconfig`, IPv4 adresa Wi-Fi adaptera), npr. `192.168.1.2`.
2. U `client/.env` postavi `VITE_API_URL=http://192.168.1.2:5000` i restartaj `npm run dev`. Vite je već podešen da sluša na svim sučeljima (`server.host: true`).
3. Dopusti portove u Windows vatrozidu (PowerShell kao administrator):
   ```powershell
   New-NetFirewallRule -DisplayName "Dev 5173,5000" -Direction Inbound -Protocol TCP -LocalPort 5173,5000 -Action Allow -Profile Public,Private
   ```
4. Na mobitelu otvori `http://192.168.1.2:5173`.

## Napomene

- **PWA i push obavijesti:** aplikacija je instalabilna (manifest + `client/public/sw.js`). Push radi samo preko HTTPS-a (ili na `localhost`). Backend treba `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` i `VAPID_SUBJECT`; ključeve generiraj s `npx web-push generate-vapid-keys` u `backend/`. Bez njih je push isključen. Korisnik ga uključuje na stranici **Moj profil**. Backend svakih 15 s šalje nove retke iz `notifications` (`push_sent_at IS NULL`). Privremene ikone se generiraju s `node scripts/generate-icons.mjs` u `client/`.
- **Automatski prijedlozi druženja** (`backend/services/autoEvents.js`): jednom dnevno, nakon 9 h po zagrebačkom vremenu, svaka grupa s barem 2 člana koja u sljedećih 7 dana nema nijedno druženje (osim otkazanih) dobiva prijedlog. Dan u tjednu, vrijeme i lokacija uzimaju se iz dosadašnjih druženja grupe (zadano petak 19:00). Takvo druženje (`events.is_auto`) smije urediti ili obrisati svaki član grupe. Ako se uredi, glasovi se brišu, a ostali članovi dobivaju obavijest. Postojeća baza treba migraciju `migrations/002_auto_events.sql`.
- Nema cron jobova. Potvrda događaja (kad skupi dovoljno glasova „yes”) radi se triggerom u bazi, a status „Završeno” izvodi se pri čitanju. Jedino `create_event_reminders()` (podsjetnici) zahtijeva periodično pozivanje, a trenutno ga nitko ne poziva.
- Ako događaju nije zadan kraj, uzima se početak + 3 sata.
- `.env` datoteke ne spremaj u git.
