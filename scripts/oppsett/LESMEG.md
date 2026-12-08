# Oppsett av baner og lag

Filene her brukes med `scripts/import-setup.mjs` for å legge inn baner og lag for en klubb,
i stedet for å taste dem inn under **Admin**.

- `hbk.json` – Hønefoss BK sine baner og lag. Brukes også som testdata i demoen og emulatoren.
- `mal-baner.csv` og `mal-lag.csv` – maler for nye klubber. Åpne dem i Excel, Numbers eller
  Google Sheets, fyll inn, og lagre som CSV.

## Kolonner

**Baner**

| Kolonne | Forklaring |
|---|---|
| Navn | Påkrevd. Slik banen vises i appen. |
| Deler | 1, 2 eller 4: hvor mange deler banen kan deles i. Påkrevd for nye baner. Kan ikke endres senere. |
| Kampnavn | Navnet banen har i kampoppsettet på fotball.no. Flere skilles med `\|`. |
| Favoritt | ja/nei. Favorittene vises i kalenderen og på infoskjermen som standard. |
| I bruk | ja/nei. Standard ja. |
| Id | Valgfri. Lages ellers av navnet. |

**Lag**

| Kolonne | Forklaring |
|---|---|
| Navn | Påkrevd. |
| Gruppe | For eksempel Barn, Ungdom eller Voksen. |
| Kalenderlenke | Lenken til «Abonner på kalender» for laget på fotball.no. |
| Hold av (min) | Hvor lenge en hjemmekamp holder av banen. 15–360, standard 120. |
| Før avspark (min) | Hvor lenge før avspark banen holdes av. 0–120, standard 30. |
| Kampdeler | `hel`, `halv a`, `halv b` eller `kvart`. Standard hel. |
| Aktiv | ja/nei. Standard ja. |
| Id | Valgfri. Lages ellers av navnet. |

Tomme celler betyr «ikke oppgitt»: for nye baner og lag brukes standardverdien, og for de som
finnes fra før, beholdes det som står der.

## Slik virker importen

- Rader kobles til det som finnes på id, ellers på navn. Da oppdateres bare kolonnene som er fylt inn.
- Ingenting slettes. Sett «I bruk»/«Aktiv» til nei for å ta noe ut av bruk.
- Uten `--apply` vises bare hva som ville skjedd. Har én rad feil, lagres ingenting.
- Importen skrives i klubbens endringslogg.
