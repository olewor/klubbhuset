# Drift

Dette dokumentet er for den som drifter løsningen, nå og senere.

## Kontoer og eierskap

Fyll ut tabellen og hold den oppdatert. Ingen konto skal bare eies av én privatperson.

| Hva | Konto / eier | Hvem har tilgang |
|---|---|---|
| Google-konto som eier Firebase-prosjektene | [FYLL INN] | [minst to personer] |
| Firebase-prosjekt test | [prosjekt-id] | |
| Firebase-prosjekt prod | [prosjekt-id] | |
| Betalingskonto i Google Cloud (Blaze) | [kort / faktura] | |
| GitHub-organisasjon og repo | [FYLL INN] | |
| Domene | [FYLL INN, f.eks. klubbhuset.io] | |
| Resend (e-post), valgfritt | [FYLL INN] | |

## Første oppsett

### 1. Firebase-prosjekter

Opprett to prosjekter i [Firebase-konsollen](https://console.firebase.google.com), for eksempel `klubbhuset-test` og `klubbhuset-prod`. I hvert prosjekt:

1. **Bytt til Blaze-planen.** Cloud Functions krever det. Sett opp et budsjettvarsel i Google Cloud (Billing → Budgets), for eksempel 100 kr i måneden.
2. **Firestore:** opprett databasen i Native-modus, i region `eur3` (Europa).
3. **Authentication → Sign-in method:** slå på **Google** og **E-post/passord** med **E-postlenke (passordløs innlogging)**. Legg domenet ditt til under *Authorized domains*.
4. **Prosjektinnstillinger → Generelt:** registrer en web-app. Kopier verdiene til `VITE_FIREBASE_*`.
5. **Prosjektinnstillinger → Cloud Messaging → Web-konfigurasjon:** generer et nøkkelpar. Kopier den offentlige nøkkelen til `VITE_FIREBASE_VAPID_KEY`.
6. **Hosting:** legg til eget domene (Hosting → Add custom domain).

Oppdater `.firebaserc` med de riktige prosjekt-id-ene.

### 2. Tjenestekonto for GitHub

Gjør dette for hvert prosjekt: Google Cloud → IAM → Service accounts → opprett `github-deploy` med rollene

- Firebase Admin
- Cloud Functions Admin
- Service Account User
- Cloud Scheduler Admin
- Artifact Registry Administrator
- Service Usage Admin (slår på Google-tjenestene funksjonene trenger)
- Project IAM Admin (gir Googles egne tjenestekontoer rollene funksjonene trenger ved første publisering; kan fjernes når første publisering har gått bra)

Lag en JSON-nøkkel. Legg den i GitHub som hemmeligheten `FIREBASE_SERVICE_ACCOUNT` i riktig miljø (se under). Slett den lokale filen etterpå.

### 3. GitHub-miljøer

Repo → Settings → Environments: lag `test` og `prod`. Gi `prod` gjerne «Required reviewers».

| Type | Navn | Innhold |
|---|---|---|
| Secret | `FIREBASE_SERVICE_ACCOUNT` | JSON-nøkkelen over |
| Secret | `RESEND_API_KEY` | Valgfri, for e-postvarsler |
| Secret | `ANTHROPIC_API_KEY` | Brukes av AI-hjelpen (chatten) og av AI-forslag for klubber som har fått lov på driftssiden. Andre klubber legger inn egen nøkkel (Claude, ChatGPT eller Gemini) under Admin → Innstillinger. Lag nøkkelen i Claude Console (console.anthropic.com → API Keys). |
| Variable | `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | Fra web-appen i Firebase |
| Variable | `VITE_FIREBASE_VAPID_KEY` | Push-nøkkelen |
| Variable | `VITE_APP_NAME` | For eksempel `Lagtid` |
| Variable | `VITE_APP_HOST` | Eget domene for appen, f.eks. `app.lagtid.no`. Når den er satt, sendes besøk på `{prosjekt}.web.app` og `.firebaseapp.com` videre dit. Sett den først når domenet virker. |
| Variable | `VITE_GTM_ID` | Google Tag Manager på registreringen av ny klubb (`/ny-klubb`), for å måle annonser. Lastes bare etter «Godta» i samtykkebanneret, og aldri på klubbenes sider. Standard i arbeidsflyten er `GTM-MND627GC`. |
| (avledet) | `VITE_AI_HELP` | Settes av arbeidsflyten: `true` når hemmeligheten `ANTHROPIC_API_KEY` finnes, ellers `false`. Uten nøkkel skjules AI-hjelpen, og «Hjelp» går rett til skjemaet for support. |
| Variable | `MAIL_FROM`, `APP_URL` | For eksempel `Lagtid <varsel@lagtid.no>` og `https://app.lagtid.no` |
| Variable | `CONTACT_EMAIL` | Mottaker for kontaktskjemaet på produktsiden (kun testprosjektet). Tom: henvendelser lagres bare i `contactMessages`. |
| Variable | `PLATFORM_ADMINS` | E-postadressene (kommaseparert) som får tilgang til driftssiden `/drift`: alle klubber, ny klubb, support, henvendelser, forslag og AI-samtaler. Tilgangen settes ved neste innlogging. Når en ny klubb registrerer seg, får de varsel i appen og push på mobilen (hvis de har slått på push under Min side), i tillegg til e-post til `CONTACT_EMAIL`. |

### Eget domene for appen (app.lagtid.no)

Data ligger i Firestore og følger ikke adressen, så klubbene trenger ikke flyttes. Bare adressen byttes:

1. Firebase → Hosting → nettstedet for appen (ikke produktsiden) → «Add custom domain» → `app.lagtid.no`.
   Legg inn DNS-oppføringene Firebase viser hos domeneleverandøren, og vent til status er «Connected».
2. Firebase → Authentication → Settings → Authorized domains → legg til `app.lagtid.no`.
3. GitHub-miljøet: sett `APP_URL=https://app.lagtid.no` og `VITE_APP_HOST=app.lagtid.no`, og publiser på nytt.
4. Gamle lenker til `.web.app` sendes videre med samme sti. Brukerne må logge inn én gang til på ny adresse,
   og slå på varsler på nytt (innlogging og varsler hører til adressen i nettleseren).

### E-post med Resend

1. Lag konto på resend.com, og legg til domenet (Domains → Add domain), f.eks. `honefossbk.no`.
2. Resend viser noen DNS-oppføringer (SPF/DKIM, TXT og MX). Den som styrer DNS for domenet, legger dem inn. Trykk «Verify» når de er lagt inn.
3. Lag en API-nøkkel (API Keys → Create, «Sending access»), og legg den inn som secret `RESEND_API_KEY` i GitHub-miljøet.
4. Sett variabelen `MAIL_FROM`, f.eks. `HBK Klubbhuset <klubbhuset@honefossbk.no>` (må være på det verifiserte domenet), og `APP_URL` til adressen til appen.
5. Publiser på nytt (Actions → Deploy → Run workflow), så blir nøklene med.

E-post går bare til personer som har logget inn minst én gang (adressen hentes fra innloggingen).

### 4. Første publisering

Push til `main`. Workflowen **Publiser** bygger og publiserer til testmiljøet. Første gang tar det 5–10 minutter, fordi Google aktiverer API-er og bygger indekser.

Produksjon: Actions → Publiser → Run workflow → `prod`, eller lag en tag: `git tag v1.0.0 && git push --tags`.

### 5. Opprett klubben

```bash
gcloud auth application-default login     # eller GOOGLE_APPLICATION_CREDENTIALS=nøkkel.json
node scripts/create-club.mjs --project klubbhuset-prod --id hbk --name "Hønefoss BK" --short HBK \
  --admin baneansvarlig@eksempel.no --logo https://…/logo.png
```

### 6. Legg inn baner og lag

Med importskriptet slipper baneansvarlig å taste inn alle baner og lag for hånd. Fyll inn malene i `scripts/oppsett/` (CSV fra et regneark) eller lag en JSON-fil som `scripts/oppsett/hbk.json`. Se `scripts/oppsett/LESMEG.md` for kolonnene. Skriptene kan kjøres fra Cloud Shell i Google Cloud (ikonet `>_`), som allerede er logget inn på prosjektet.

```bash
# Første gang: hent koden og bygg den delte koden skriptene bruker
git clone https://github.com/olewor/klubbhuset.git && cd klubbhuset
npm ci --prefix functions && npm run build --prefix functions
# Se hva som vil skje. Ingenting lagres.
node scripts/import-setup.mjs --project klubbhuset-prod --club hbk --file scripts/oppsett/hbk.json
# Lagre
node scripts/import-setup.mjs --project klubbhuset-prod --club hbk --file scripts/oppsett/hbk.json --apply
# Fra regneark
node scripts/import-setup.mjs --project klubbhuset-prod --club nyklubb --fields baner.csv --teams lag.csv --apply
# Faste treningstider for en sesong (ukentlige serier)
node scripts/import-setup.mjs --project klubbhuset-prod --club hbk --trainings scripts/oppsett/hbk-treningstider-vinter.csv --apply
# Hent ut oppsettet, f.eks. for å kopiere fra test til produksjon
node scripts/import-setup.mjs --project klubbhuset-test --club hbk --export oppsett.json
```

Skriptet kan kjøres flere ganger. Det kobler på id eller navn, endrer bare det som er fylt inn, og sletter ingenting. Har én rad feil, lagres ingenting.

Baneansvarlig logger så inn på `https://<domene>/c/hbk`, legger inn kalenderlenkene fra fotball.no (hvis de ikke var med i filen) og inviterer lagledere under **Admin**.

## Rutiner

### Hver sesong (baneansvarlig, i appen)

- **Lag:** Legg inn nye lag, og sett gamle lag til «ikke aktivt».
- **Kalenderlenker:** Legg inn kalenderlenkene fra fotball.no for lagene (Admin → Lag), og trykk «Hent kamper nå».
- **Treningstider:** Lag en runde under Admin → Treningsønsker, steng booking for lagledere i perioden og send den ut. Når fristen er ute: steng runden, lag forslag (eventuelt AI-forslag), juster og trykk «Opprett treningstider». Åpne booking igjen etterpå. Gamle serier som ikke skal videre, frigis først, ellers kolliderer de.
- **Lagledere:** Oppdater listen (Admin → Personer).
- **Stengte baner:** Steng gressbanen for vinteren (Admin → Stengte baner).
- **Eksterne lag:** Merk lag fra andre klubber som eksterne (Admin → Lag), og inviter kontaktpersonen som lagleder for lagene sine (Admin → Personer). Velg hvilke baner de kan søke om (Admin → Baner og rom).
- **Spillerlister:** Lim inn spillerlistene fra FIKS når lagene er satt opp (Admin → Spillere), og slett listene til lag som er lagt ned.
- **Dommere:** Oppdater dommerlisten og satsene (Admin → Dommere).
- **Nøkler:** Minn dem som har nøkler, om å levere ved sesongslutt (Admin → Nøkler).
- **Banebruk:** Sett periodene for sesongen (Admin → Banebruk), og last ned tabellen når perioden er over, som grunnlag for faktura.

### Hver måned (drift)

- Se over kostnadene i Google Cloud Billing.
- Se om GitHub har forslag om oppdateringer (Dependabot), og slå sammen de som passerer sjekkene.

### Hvert år (drift)

- **Node-versjonen til Cloud Functions** (`engines.node` i `functions/package.json` og `node-version` i workflowene). Google avvikler gamle versjoner omtrent hvert annet år. Oppdater, kjør testene og publiser.
- **Firebase-pakkene:** Oppdater `firebase` i `web` og versjonen i `web/public/firebase-messaging-sw.js` samtidig.
- **Tilgang:** Gå gjennom hvem som har tilgang til Google-kontoen, GitHub og domenet.

## Kostnader

For én klubb holder bruken seg normalt innenfor gratiskvotene:

- **Firestore:** 50 000 lesinger per dag gratis.
- **Cloud Functions:** 2 millioner kall per måned gratis.
- **Hosting:** 10 GB lagring.

Cloud Scheduler gir 3 gratis jobber per konto. Løsningen bruker 2 (kampsynk og påminnelse). Med flere klubber på samme prosjekt brukes fortsatt bare disse 2 jobbene.

Resend har et gratisnivå for e-post. Push-varsler (FCM) er gratis.

AI-forslag betales av klubben selv hos leverandøren (egen nøkkel), unntatt klubber som har fått bruke Lagtids nøkkel. Ett forslag for en klubb med rundt 50 lag koster typisk noen få kroner, og det brukes et par ganger i sesongen.

## Vanlige problemer

| Symptom | Årsak og løsning |
|---|---|
| «The query requires an index» i loggen | Indekser bygges etter publisering. Vent noen minutter. Ellers mangler den i `firestore.indexes.json`. Legg den til og publiser. |
| Kamper kommer ikke inn | Sjekk Admin → Oversikt. Er kalenderlenken riktig? Inneholder «sted» i kampene et av banens kampnavn (Admin → Baner)? |
| Kamp ligger på feil bane | Kampnavnene er for like, for eksempel «Kunstgress» på begge baner. Gjør dem mer spesifikke. |
| Lagleder får ikke tilgang | Invitasjonen må være på nøyaktig samme e-postadresse som de logger inn med. Sjekk Admin → Personer. |
| E-postlenken åpner appen i feil vindu på iPhone | Kjent begrensning når appen er lagt på hjemskjermen. Be dem bruke «Fortsett med Google», eller åpne lenken i Safari og logge inn der. |
| Ingen push-varsler på iPhone | Appen må være lagt til på hjemskjermen (iOS 16.4 eller nyere), og push må være slått på under «Mine». |
| Feil i Cloud Functions | `firebase functions:log --project <id>`, eller Google Cloud → Logging. |

## Sikkerhetskopi

Slå på planlagt sikkerhetskopi av Firestore: Google Cloud → Firestore → Disaster recovery → Backups, for eksempel daglig med 7 dagers lagring.

Gjenoppretting gjøres til en ny database. Se Googles dokumentasjon.

## Personvern

- **Hva lagres:** navn og e-post for lagledere og baneansvarlige, hvilke lag de har ansvar for og rollen deres (trener, lagleder o.l.). Navn og rolle (ikke e-post) ses av alle innloggede i klubben på lagsiden. Bookinger inneholder lagnavn, ikke personer. Påmeldinger til dugnad inneholder bare navnet forelderen selv skrev inn, lag, oppgave og oppmøte (ikke barnets navn). De kan bare ses av lagleder for laget og baneansvarlig. Forespørsler om leie inneholder navn, e-post, valgfri mobil og formål, og kan bare ses av baneansvarlig. Spillerlister har navn, fødselsår, valgfri posisjon og om spilleren er «ute» en periode (uten årsak), og kan ses av lagleder for laget og baneansvarlig. Dommerlisten har navn, kontonummer og valgfri e-post, og bare baneansvarlig ser kontonumrene. Lagledere ser bare navnene. Prøvetrening har barnets navn og fødselsår og kontaktinfo til en foresatt, og kan bare ses av lagleder for lagene som passer og baneansvarlig. Nøkkelregisteret har navnet på den som har nøkkelen, og ses av baneansvarlig og personen selv. Klubbens forslagskasse har forslaget og valgfritt navn og e-post (ingenting ved anonyme forslag), kan bare ses av baneansvarlig og slettes etter ett år. Samkjøring viser bare fornavn og en kort kommentar, åpent for alle med lenken til lagsiden. Appen har ingen sporing fra Google eller andre, bortsett fra Google Tag Manager på registreringen av ny klubb, og der bare etter samtykke (`ConsentBanner`).
- **Treningsønsker:** inneholder bare lag, tider, baner og en valgfri kommentar, og kan ses av lagleder for laget og baneansvarlig. Bruker klubben «AI-forslag», «Importer med AI» eller «Oppsummer med AI», sendes lagnavn, banenavn, ønskede tider, bruks-tall eller innlimt tekst (uten e-post og telefonnumre) til leverandøren klubben har valgt (Anthropic, OpenAI eller Google, alle i USA). Med egen nøkkel er klubben selv kunde hos leverandøren. Ingen personopplysninger sendes, men be lagledere om ikke å skrive navn i kommentarfeltet. Kommentaren sendes ikke til AI-leverandøren.
- **Klubbens ansvar:** Klubben er behandlingsansvarlig. Leverandøren av løsningen er databehandler, og Google er underdatabehandler. Godta Googles databehandlervilkår i Firebase-konsollen (Prosjektinnstillinger → Personvern).
- **Sletting:** Når en person fjernes under Admin → Personer, forsvinner tilgangen. Brukerkontoen kan slettes i Authentication. Dugnadspåmeldinger og oppmøte slettes automatisk når klubbens lagringstid er ute (standard 30 dager etter dugnaden; klubben kan velge opptil 400, f.eks. 365 for å rapportere for hele året). Forespørsler om leie slettes 90 dager etter leiedatoen. Forespørsler om prøvetrening slettes etter 90 dager. Innlegg om samkjøring (bare fornavn) slettes i uka etter kampen. Spillere slettes når baneansvarlig kvitterer for at de er fjernet i FIKS, eller når hele listen slettes (Admin → Spillere). Dommerutbetalinger er regnskapsbilag og beholdes i 5 år. De slettes ikke automatisk. Jobben `cleanupDugnadSignups` går mandager kl. 03:20. Påmeldingene slettes også med en gang når dugnaden slettes. Skal klubben lagre oppmøte i et år, bør det stå i personvernerklæringen hvorfor (rapportering). Forelderen kan melde seg av selv fra samme nettleser; ellers kan lagleder fjerne påmeldingen.
- **Misbruk:** Påmelding og forespørsel om leie krever ikke innlogging. Antallet er begrenset av plassene på dugnaden, og lagleder kan fjerne useriøse påmeldinger. Skulle det bli et problem, kan App Check slås på for funksjonene.

## Driftssiden, support og AI-hjelp

- **Driftssiden** (`/drift`) er for leverandøren av Lagtid, ikke for klubbene. Den som står i `PLATFORM_ADMINS`, får
  egenskapen `platformAdmin` på innloggingen (settes av `acceptInvites`). Firestore-reglene og funksjonene sjekker den.
  Herfra opprettes nye klubber (samme standardoppsett som `scripts/create-club.mjs`).
  «Åpne som admin» gir driftsansvarlig tilgang som baneansvarlig i en klubb (`platformJoinClub`), for oppsett og support.
  Det blir et vanlig medlemskap merket «Lagtid support», som klubben ser under Personer og i loggen, og kan fjerne.
  Driftsansvarlig har ellers ingen tilgang til klubbenes data.
- **Bruksstatistikk** (fanen «Bruk» på driftssiden): Cloud Functions teller bruk av funksjoner per klubb og dag i
  `usageStats/{clubId}_{YYYY-MM}` (`appStats.ts`): økter, bookinger, dugnadspåmeldinger, bestillinger, utleie, prøvetrening,
  samkjøring, invitasjoner og AI-verktøy. Bare tall, ingen personer, ingen informasjonskapsler og ingen sporing i nettleseren,
  så det trengs ikke samtykke. Én liten skriving per hendelse, og bare driftsansvarlig kan lese.
- **AI-hjelpen** (knappen «Hjelp» i toppmenyen) er for innloggede brukere og svarer bare ut fra
  `functions/guide/brukerveiledning.md`. Den får ingen data fra klubben. Krever hemmeligheten `ANTHROPIC_API_KEY`.
  Hver bruker kan stille 40 spørsmål i døgnet. Samtalene lagres i `helpChats` uten navn eller e-post og slettes etter 90 dager.
  **Oppdater brukerveiledningen når appen endres**, ellers svarer hjelpen feil.
- **Supportsaker** (`supportTickets`) kommer fra «Send til support» i hjelpen, også fra folk som ikke er logget inn.
  De og henvendelsene fra nettsiden (`contactMessages`) besvares på driftssiden, og svaret går på e-post.
  Avsluttede saker slettes etter ett år (`cleanupPlatform`, hver natt).
- **Forslagskassen** (`suggestions`, fanen «Forslag»): «Foreslå en forbedring» i hjelpen. Brukeren velger område og kan
  sende uten navn og e-post; da kan forslaget ikke besvares. Uten innlogging tas det imot maks 100 forslag i døgnet
  (`meta/suggestionUsage`). Nye forslag varsles til `CONTACT_EMAIL`. Avsluttede forslag slettes etter ett år.

## Abonnement og fakturering

- Prisen er lik for alle: 249 kr i måneden eller 1.245 kr for et halvår, inkl. mva (`functions/src/shared/subscription.ts`).
  Det står aldri «eks. mva» og ordet «binding» brukes ikke i appen.
- Abonnementet ligger i `billing/{clubId}`: status (prøveperiode, aktiv, oppsagt), sluttdato for gratisperioden som fast dato,
  betaling (månedlig eller halvår), første fakturamåned, kontaktperson, e-post og organisasjonsnummer.
  Baneansvarlig ser det under Admin → Innstillinger, og kan si opp eller angre og endre fakturakontakt.
- **Selvregistrering:** `/ny-klubb`. Brukeren logger inn først (bekreftet e-post), registrerer klubben med
  organisasjonsnummer og blir baneansvarlig. Gratisperioden settes til `DEFAULT_TRIAL_ENDS` (30.06.2027).
  Samme organisasjonsnummer kan bare registreres én gang, og én bruker kan registrere høyst tre klubber.
- **Oppsigelse:** månedlig løper ut måneden. Halvår løper ut perioden hvis det sies opp senest én måned før periodeslutt,
  ellers neste periode. I prøveperioden løper det ut gratisperioden. Deretter settes `clubs/{id}.readOnly`, og reglene og
  funksjonene stopper alle endringer. Ingenting slettes. Prøveperioden alene sperrer aldri.
- **Daglig jobb** (`subscriptionDaily`, kl. 07.17): e-post til kontaktperson og baneansvarlige 30 dager før gratisperioden
  slutter, med pris og hva som skjer videre, og lesetilgang for oppsagte klubber der perioden er ute.
- **Fakturagrunnlag:** driftssiden → «Fakturagrunnlag». Velg måned og last ned CSV (klubb, kontaktperson, e-post,
  organisasjonsnummer, periode, beløp). Faktura sendes utenfor Lagtid, forskuddsvis. Halvår faktureres 1. mars og
  1. september. Starter et halvår midt i en periode, faktureres resten av perioden med månedspris.
- Når gratisperioden er ute, setter du klubben til «Aktiv» med betaling (eller «Oppsagt») på driftssiden.
- **Gratis avtale:** status «Gratis avtale» gir varig gratis bruk (f.eks. for pilotklubben). Klubben faktureres aldri,
  får ikke varsel om slutt på gratisperioden og kan ikke si opp selv. Settes per klubb på driftssiden, aldri i koden.
  Klubber som ble opprettet før abonnement fantes, har ingen `billing`; åpne klubben på driftssiden og lagre for å lage det.
- **Potensiell inntekt:** øverst på driftssiden → «Klubber». Viser per år inkl. mva hva aktive klubber betaler, og hva
  klubbene i prøveperioden gir hvis alle fortsetter (spenn mellom halvår og månedlig når betaling ikke er valgt).
  Gratis avtale og oppsagte regnes ikke med (`incomeForecast` i `shared/subscription.ts`).
