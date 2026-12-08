# Oppsett av baner og lag

Filene her brukes med `scripts/import-setup.mjs` for å legge inn baner og lag for en klubb,
i stedet for å taste dem inn under **Admin**.

- `hbk.json` – Hønefoss BK sine baner og lag. Brukes også som testdata i demoen og emulatoren.
- `hbk-treningstider-vinter.csv` – HBKs faste treningstider vinteren 2026/27 (19. okt – ca. påske), gjort om
  fra klubbens regneark. Ingen personopplysninger.
- `mal-baner.csv`, `mal-lag.csv` og `mal-treningstider.csv` – maler for nye klubber. Åpne dem i Excel, Numbers eller
  Google Sheets, fyll inn, og lagre som CSV.

## Kolonner

**Baner**

| Kolonne | Forklaring |
|---|---|
| Navn | Påkrevd. Slik banen vises i appen. |
| Gruppe | For eksempel Kunstgress, Gress eller Hall. Hver gruppe får sin farge i kalenderen. |
| Deler | 1, 2 eller 4: hvor mange deler banen kan deles i. Påkrevd for nye baner. Kan ikke endres senere. |
| Kampnavn | Navnet banen har i kampoppsettet på fotball.no. Flere skilles med `\|`. |
| Favoritt | ja/nei. Favorittene vises i kalenderen og på infoskjermen som standard. |
| I bruk | ja/nei. Standard ja. |
| Eksterne | ja/nei. Om eksterne lag (andre klubber) kan søke om tid her. Standard nei. |
| Id | Valgfri. Lages ellers av navnet. |

Utleie med prispakker (`rental`) kan bare oppgis i JSON-filen, se Klubbhuset 2. etg i `hbk.json`.
Det er ofte enklere å sette det opp under Admin → Baner og rom.

**Lag**

| Kolonne | Forklaring |
|---|---|
| Navn | Påkrevd. |
| Gruppe | For eksempel Barn, Ungdom eller Voksen. Lagene sorteres etter gruppe. |
| Fargegruppe | For eksempel 8–9 år eller A-lag. Gir laget farge i kalenderen. Tom: fargen til gruppen. |
| Kalenderlenke | Lenken til «Abonner på kalender» for laget på fotball.no. |
| Hold av (min) | Hvor lenge en hjemmekamp holder av banen. 15–360, standard 120. |
| Før avspark (min) | Hvor lenge før avspark banen holdes av. 0–120, standard 30. |
| Kampdeler | `hel`, `halv a`, `halv b` eller `kvart`. Standard hel. |
| Aktiv | ja/nei. Standard ja. |
| Ekstern | ja/nei. Lag fra en annen klubb. Bookingene deres må alltid godkjennes. |
| Klubb | Klubben et eksternt lag hører til, for eksempel Haugsbygd IF. |
| Id | Valgfri. Lages ellers av navnet. |

**Treningstider** (`--trainings`). Hver rad blir en ukentlig serie med bookinger.

| Kolonne | Forklaring |
|---|---|
| Dag | Mandag–søndag (eller man, tir …). |
| Bane | Navnet på banen, som i appen. |
| Del | `hel` (eller tom), `halv a`, `halv b` (også `Bane A`/`Bane B`), eller `a øvre` osv. på 4-delte baner. |
| Fra, Til | Klokkeslett på hele kvarter, f.eks. `17:30`. |
| Lag | Navnet på laget. Tom = arrangement uten lag (da må Tittel fylles inn). |
| Tittel | Valgfri. Det som vises i kalenderen. Standard er lagets navn. |
| Fra dato, Til dato | Perioden. Tom = `--from`/`--to`. Datoer som har vært, hoppes over. |
| Merknad | Valgfri. Vises på bookingen. |

Tider som allerede er opptatt, eller der banen er stengt, hoppes over og står i rapporten. Hver rad får en fast
serie-id, så samme fil kan kjøres igjen uten at noe blir dobbelt. Ganger som er frigitt eller flyttet i appen,
lages ikke på nytt.

Andre klubber, skoler og leietakere legges inn som lag i gruppen **Eksterne**, med Ekstern = ja og navnet på
klubben. Da får de egen lagside og kalenderlenke. Kontaktpersonen i den andre klubben inviteres under Personer
som lagleder for lagene sine. De kan da søke om tid på baner med Eksterne = ja, og melde fra om tider de ikke brukte.

Tomme celler betyr «ikke oppgitt»: for nye baner og lag brukes standardverdien, og for de som
finnes fra før, beholdes det som står der.

## Slik virker importen

- Rader kobles til det som finnes på id, ellers på navn. Da oppdateres bare kolonnene som er fylt inn.
- Ingenting slettes. Sett «I bruk»/«Aktiv» til nei for å ta noe ut av bruk.
- Uten `--apply` vises bare hva som ville skjedd. Har én rad feil, lagres ingenting.
- Importen skrives i klubbens endringslogg.

**Farger i oppsettfilen (JSON)**

`groupColors` setter klubbens farge per fargegruppe eller gruppe, for eksempel
`{ "teams": { "A-lag": "morkgronn" }, "fields": { "Gress": "bla" } }`. Gyldige farger: gronn, bla, oransje,
lilla, turkis, rosa, gul, gra, brun, marine, rod, lysbla, lysgronn, morkgronn, morkgra.
