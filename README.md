# Lagtid – banebooking og dugnader for idrettslag

Produktet het tidligere Klubbhuset. Repoet og Firebase-prosjektet beholder det gamle navnet.

Lagledere booker baner selv, kamper fra fotball.no legges inn automatisk, og alle får varsel når noe endres.
Bygget på Firebase (Auth, Firestore, Cloud Functions, Hosting, Cloud Messaging) og React.

**Dette er versjon 1.** Den har:

- **Banekalender:** dag, uke eller måned, fordelt på baner eller på lag. Dagsvisning etter bane viser hver banedel (hel, halv og kvart) på en tidsakse. Lag- og banegrupper har hver sin farge, som klubben kan endre. Den er åpen for alle, uten innlogging.
- **Favorittbaner:** de mest brukte banene vises som standard i kalenderen og på infoskjermen. Resten ligger under «Alle baner».
- **Forklaring på hver side:** en kort tekst øverst forteller hva siden er til. Den kan skjules.
- **Lagsider:** egen side per lag med faste treningstider, de neste to ukene, hjemmekamper og kalenderlenke. Lagleder legger selv inn tekst, lenker og datoer som dugnader og foreldremøter, offentlig eller bare for innloggede.
- **Dugnader:** admin gir dugnader til alle lag, en gruppe eller enkeltlag, med oppgaver og antall per lag. Kampdugnader lages fra hjemmekamper med en mal per A-lag (for eksempel herrer og damer). Dugnadene vises på lagsidene, i kalenderen og i lagets kalenderabonnement. Foreldre melder seg på oppgavene uten å logge inn (bare navn), lagleder ser hvem som kommer og krysser av for oppmøte, og admin får oppmøte per lag for året til rapportering.
- **Utleie:** hvem som helst kan be om å leie klubbhus og møterom, med prispakker (for eksempel hel helg eller per time), medlemsrabatt, ledige tider og leievilkår. Baneansvarlig godkjenner, og tiden bookes i kalenderen.
- **Eksterne lag:** lag fra andre klubber får egen innlogging. De søker om tid på baner klubben har åpnet for dem, og melder fra om tider de ikke brukte. Søknadene må godkjennes.
- **Banebruk:** tabell over treninger per lag på utvalgte baner og perioder (for eksempel høst og vinter), med CSV-nedlasting, som grunnlag for å fakturere eksterne lag.
- **Utstyr og ressurser:** minibuss, ballmaskin, telt og kioskvogn bookes som en bane.
- **Nøkler:** register over nøkler og brikker, med frist, påminnelse og CSV. Personen ser nøklene sine på Min side.
- **Prøvetrening:** åpent skjema der foreldre melder at barnet vil prøve å trene. Går til lagleder for riktig årskull, og slettes etter 90 dager.
- **Rapport til kommunen:** lag, spillere etter alder, treninger, kamper og banetimer per bane i en periode, med CSV og utskrift.
- **Sponsorer:** logoer etter tur på infoskjermen og på lagsidene, for hele klubben eller enkeltlag. Bare visning.
- **Samkjøring til bortekamper:** bortekampene hentes fra fotball.no, og foreldre tilbyr eller ber om plass i bilen med bare fornavn.
- **Spillerlister:** spillerne fra FIKS per lag (limes inn fra Excel). Lagleder melder fra om nye spillere og spillere som slutter, og krysser av for det klubben velger, som depositum for drakt, drakt levert og treningsavgift.
- **Dommerhonorar:** klubben har en dommerliste med kontonummer og satser. Lagleder velger hvem som dømte hjemmekampen, eller legger inn en dommer utenfor listen. Baneansvarlig godkjenner, skriver ut utbetalingskvitteringer, laster ned fil til nettbanken og markerer som utbetalt.
- **Treningsønsker før sesongen:** baneansvarlig sender ut en runde til lagene, som svarer med antall økter og 1., 2. og 3. prioritet (dag, tid, bane og andel av banen). Booking kan stenges for lagledere til tidene er fordelt. Baneansvarlig ser alle ønskene samlet, får forslag til fordeling (automatisk eller med AI: klubbens egen Claude, ChatGPT eller Gemini), justerer, og legger tidene inn i kalenderen med ett trykk.
- **Min side for lagledere:** lagledere kommer rett hit når de logger inn. Har man flere lag, vises alt samlet, med knapper for å se ett lag av gangen.
- **Booking for lagledere:** enkeltbooking eller ukentlig serie, med sjekk av ledig tid mens man velger. Dobbeltbooking er umulig.
- **Godkjenning:** klubben velger om bookinger bekreftes med en gang eller må godkjennes av baneansvarlig.
- **Kamper fra fotball.no:** lagenes kalenderlenker hentes hver natt kl. 03. Hjemmekamper reserverer banen, og bookinger som kolliderer merkes «må flyttes».
- **Dra i kalenderen:** med mus kan lagleder og baneansvarlig dra en økt til ny tid, dra i topp- eller bunnkanten for å starte tidligere eller slutte senere, og i ukevisningen dra den til en annen dag. Bare den ene gangen endres.
- **Endre én gang i en serie:** «Endre tid for denne gangen» flytter én trening (tid, bane eller banedel) uten å røre resten av serien. «Frigi bare denne gangen» frigir én trening, og «Frigi resten av serien» frigir alle senere.
- **Frigi tid:** «Vi bruker ikke banen» gjør tiden ledig for andre lag. Etterpå kan laget melde «Vi brukte ikke tiden», så den ikke telles i banebruken.
- **Garderober:** baneansvarlig fordeler garderober per booking.
- **Stengte baner:** for snø, vedlikehold eller vintersesong. Berørte lag varsles.
- **Varsler:** i appen, som push-varsel og som e-post ved viktige endringer. Påminnelse kl. 17 dagen før.
- **Kalenderlenker (iCal):** per lag, per bane og for hele klubben.
- **Infoskjerm** for TV i klubbhuset: `/c/<klubb>/skjerm`.
- **Admin:** baner, lag, personer og invitasjoner, innstillinger (med opplasting av logo) og logg over endringer.
- **Flere klubber:** samme løsning kan driftes for mange klubber, med data skilt per klubb.

## Struktur

```
functions/          Cloud Functions (TypeScript)
  src/shared/       Felles logikk og typer, brukes også av webappen (@shared)
  src/bookings.ts   Booking, frigi, godkjenne, garderober, sperringer
  src/matches.ts    Kampsynk fra fotball.no
  src/misc.ts       Invitasjoner, kalenderlenker, påminnelser
  src/notify.ts     Varsler (app, push, e-post)
web/                Webappen (React + Vite), installerbar som app (PWA)
  preview/          Testdata og etterligning av Firebase for `npm run demo`
scripts/            Opprette klubb, importere baner og lag, testdata til emulatoren
  oppsett/          Oppsettfiler (HBK) og CSV-maler for nye klubber
firestore.rules     Sikkerhetsregler
docs/               ARKITEKTUR.md og DRIFT.md
```

## Kom i gang lokalt

Krever Node 22 og Java 21 (for emulatorene).

```bash
npm i -g firebase-tools
npm run install:all
cp web/.env.example web/.env.local        # sett VITE_USE_EMULATORS=true
npm run emulators                          # i ett vindu
npm run seed -- deg@eksempel.no            # i et annet vindu: testklubb «hbk»
npm run dev                                # åpne http://localhost:5173/c/hbk
```

Logg inn med «Fortsett med Google» i emulatoren (den viser en testinnlogging) med samme e-post som du ga til `seed`.
Da blir du baneansvarlig i testklubben.

Vil du bare se hvordan appen ser ut, uten Firebase og emulatorer:

```bash
npm run demo --prefix web                  # http://localhost:5174/c/demo, testdata i minnet
```

Statisk demo til å vise frem eller sende videre (kan legges på hvilken som helst statisk vert):

```bash
cd web && npx vite build --config vite.demo-static.config.ts   # → web/dist-demo/
```

Demoen viser den oppdiktede klubben «Eksempel IL» (`web/preview/seed-demo.js`), og kan vises til hvem som helst.
Med `DEMO_CLUB=hbk` foran kommandoen brukes HBK-testdataene (`web/preview/seed.js`) i stedet, og den statiske
demoen havner i `web/dist-demo-hbk/`.

I den statiske demoen kan man bytte rolle i den gule stripen øverst: baneansvarlig (admin), lagleder, ekstern klubb eller ikke innlogget.

`site/` er en enkel produktside for Lagtid (én HTML-fil). Skjermbildene i `site/bilder/` er tatt fra den nøytrale demoen.
Siden publiseres til Firebase Hosting-nettstedet `lagtid` (lagtid.no) av `.github/workflows/deploy.yml` (etter appen,
bare for testprosjektet). Den har egen `site/firebase.json`, så appen berøres ikke. Kontaktskjemaet går til funksjonen
`contact`, som lagrer henvendelsen i `contactMessages` og sender den til variabelen `CONTACT_EMAIL` når e-post er satt opp.

Tester og typesjekk:

```bash
npm test          # enhetstester for tid, luker, iCal, kampsynk og import
npm run typecheck
```

## Sette opp ekte miljø

Se [docs/DRIFT.md](docs/DRIFT.md). Kortversjon:

1. Lag to Firebase-prosjekter (test og prod) på klubbens eller selskapets Google-konto, med Blaze-plan.
2. Slå på Authentication (Google og e-postlenke), Firestore (eur3) og Cloud Messaging.
3. Fyll inn GitHub-miljøene `test` og `prod` med variabler og hemmeligheter.
4. Push til `main` publiserer til test. Produksjon publiseres manuelt eller med en tag `v*`.
5. Opprett klubben: `node scripts/create-club.mjs --project <prod> --id hbk --name "Hønefoss BK" --admin <e-post>`.
6. Legg inn baner og lag fra fil: `node scripts/import-setup.mjs --project <prod> --club hbk --file scripts/oppsett/hbk.json --apply`. Treningstider for sesongen legges inn med `--trainings`. Se `scripts/oppsett/LESMEG.md`.

## Lisens

Proprietær. Alle rettigheter forbeholdt.

`site/video/lagtid-gjennomgang.mp4` er et opptak av den nøytrale demoen med teksting, og `site/video.html` viser det.
Opptaket lages med `site/verktoy/opptak.cjs` (Playwright, mot `web/dist-demo` servert på port 4599) og settes sammen med
`site/verktoy/sett-sammen.py` (ffmpeg).
