# Lagtid – oversikt over hele løsningen

*Status per 17. desember 2026. Skrevet for å finne ut hvilke funksjoner som mangler.*

## Hva Lagtid er

Lagtid er en nettbasert app for idrettslag. Den samler banebooking, kamper, dugnader, utleie og administrasjon. Produktet het tidligere «Klubbhuset».

- **Første kunde:** Hønefoss BK (fotball). Løsningen skal også kunne selges til andre klubber og idretter.
- **Plattform:** web-app som kan installeres på mobilen (PWA). Det finnes ingen egen app i App Store eller Google Play.
- **Språk:** bare norsk (bokmål).
- **Adresser:**
  - Nettside: lagtid.no (domenet er koblet til, HTTPS-sertifikatet lages nå). Fram til det er klart: lagtid.web.app.
  - App: app.lagtid.no (DNS-oppføringen er lagt inn, venter på kobling). Den gamle adressen klubbhuset-bbafe.web.app blir sendt videre dit.
- **Teknikk:** Firebase (innlogging, database, serverfunksjoner, hosting, push-varsler) og React. E-post sendes med Resend.

## Brukere og roller

| Rolle | Hvem | Hva de kan |
|---|---|---|
| **Alle (uten innlogging)** | Foreldre, spillere, publikum | Se banekalender og lagsider, abonnere på kalender, melde seg på dugnad med navn, bestille fra salgsdugnad, be om å leie lokaler |
| **Lagleder** | Trenere og lagledere | Booke baner for egne lag, se Min side, legge inn lagets egne dugnader og salg, føre oppmøte, melde inn spillere og dommere |
| **Eksternt lag** | Lag fra andre klubber som leier tid | Søke om tid på baner klubben har åpnet for dem, og melde fra om tid de ikke brukte |
| **Baneansvarlig (admin)** | Klubbens administrator | Alt i klubben: baner, lag, personer, godkjenning, dugnader, utleie, rapporter, innstillinger og abonnement |
| **Plattformadmin** | Den som drifter Lagtid | Driftssiden: alle klubber, opprette klubber, abonnement og faktura, support, henvendelser og AI-samtaler |

- **Innlogging:** Google eller lenke på e-post. Én innlogging gir tilgang til alle klubbene personen er med i, og man bytter klubb i toppmenyen.
- **Invitasjoner:** baneansvarlig inviterer personer med e-post, én og én eller fra et regneark, og velger rolle og lag.

## Funksjoner

### Banekalender og booking
- **Kalendervisninger:** dag, uke eller måned, sortert etter bane eller etter lag. Dagsvisningen viser hver banedel (hel, halv og kvart) på en tidslinje.
- **Åpen kalender:** alle kan se den, uten innlogging.
- **Favorittbaner:** vises som standard. Resten ligger under «Alle baner».
- **Farger:** lag- og banegrupper har hver sin farge, og klubben kan endre fargene.
- **Booking for lagledere:**
  - én gang eller som ukentlig serie;
  - ledig tid sjekkes mens man velger, og dobbeltbooking er umulig.
- **Godkjenning:** klubben velger om bookinger gjelder med en gang eller må godkjennes av baneansvarlig.
- **Dra i kalenderen:**
  - dra en økt til ny tid;
  - dra i kanten for å endre start eller slutt;
  - i ukevisningen dra den til en annen dag.
- **Endre i en serie:** én gang kan endres eller frigis uten å røre resten av serien, og man kan frigi resten av serien.
- **Frigi tid:**
  - «Vi bruker ikke banen» gjør tiden ledig for andre lag;
  - «Vi brukte ikke tiden» trekker den fra i banebruken.
- **Garderober:** baneansvarlig fordeler dem per booking.
- **Stengte baner:** for snø, vedlikehold eller vintersesong. Lagene som rammes, får varsel.
- **Logg:** alle endringer logges.

### Kamper fra fotball.no
- **Automatisk henting:** lagenes kalenderlenker fra fotball.no hentes hver natt kl. 03, og baneansvarlig kan også hente manuelt.
- **Hjemmekamper:** de reserverer banen, med tid til oppvarming og hvilke banedeler kampen bruker.
- **Kollisjoner:** bookinger som kolliderer med en kamp, merkes «må flyttes», og laget får varsel.
- **Ett grensesnitt:** kampsynken er bygget så andre forbund og idretter kan legges til, men det finnes bare fotball.no i dag.

### Treningsønsker før sesongen
- **Utsending:** baneansvarlig sender ut en runde med periode, frist, lag og baner. Laglederne får e-post.
- **Ønsker:** lagene svarer med antall økter i uka og 1., 2. og 3. prioritet: dag, tid, bane og hvor stor del av banen.
- **Stenge booking:** booking for lagledere kan stenges til tidene er fordelt.
- **Forslag til fordeling:** automatisk etter prioritet, eller som AI-forslag (se AI-delen nedenfor).
- **Lagring:** baneansvarlig justerer, ser kollisjoner med en gang, og legger alle tidene inn som ukentlige serier med ett trykk.

### Lagsider og Min side
- **Lagside:** hvert lag har en egen side med faste treningstider, de neste to ukene, hjemmekamper, dugnader og kalenderlenke.
- **Lagets egen info:** lagleder legger inn tekst, lenker og datoer, offentlig eller bare for innloggede.
- **Min side:** lagledere kommer hit når de logger inn, med alle lagene sine samlet eller ett om gangen.
- **Samkjøring til bortekamper** *(ny, ikke publisert)*: bortekampene hentes fra fotball.no, og foreldre tilbyr eller ber om plass i bilen med bare fornavn, uten innlogging. Kan slås av under Innstillinger.
- **Sponsorer** *(ny, ikke publisert)*: logoene vises etter tur på infoskjermen og nederst på lagsidene, for hele klubben eller enkeltlag. Bare visning.

### Utstyr, nøkler, prøvetrening og rapport *(nytt, ikke publisert)*
- **Utstyr og ressurser:** minibuss, ballmaskin, telt, kioskvogn og lignende bookes som en bane.
- **Nøkler:** register over hvem som har hvilken nøkkel eller brikke, med frist, påminnelse og CSV.
- **Prøvetrening:** åpent skjema for barn som vil prøve å trene. Går til lagleder for riktig årskull. Slettes etter 90 dager.
- **Forslagskasse:** åpent skjema der medlemmer og foreldre sender forslag til klubben, gjerne anonymt. Slettes etter ett år.
- **Rapport til kommunen:** lag, spillere etter alder og kjønn, treninger, kamper og banetimer per bane i en periode. CSV og utskrift.

### Dugnader
- **Klubbdugnader:** klubben gir en dugnad til alle lag, en gruppe eller enkeltlag, med oppgaver og hvor mange hvert lag skal stille.
- **Kampdugnader:** de lages fra hjemmekampene med en mal per A-lag.
- **Lagets egne dugnader:** lagleder kan lage, endre og slette dugnader for sitt eget lag. *(Ny, ikke publisert.)*
- **Påmelding:** foreldre melder seg på fra lagsiden med bare navnet, uten å lage bruker, og kan melde seg av selv.
- **Oppmøte:** lagleder ser hvem som kommer og krysser av for oppmøte. Klubben får oppmøte per lag for året.
- **Synlighet:** dugnadene vises på lagsiden, i kalenderen og i lagets kalenderabonnement.
- **Sletting:** påmeldinger slettes automatisk etter en frist klubben velger.

### Salgsdugnad med bestillingsside *(ny, ikke publisert)*
- **Oppsett:** en salgsdugnad kan få en enkel bestillingsside, litt som Nordkak. Laget legger inn produkter med pris, hvordan kjøperne betaler (for eksempel Vipps-nummer), levering og siste bestillingsdag.
- **Selgere:** laget legger inn selgerne med fornavn, og hver selger får sin egen lenke å dele.
- **Bestilling:** kjøpere bestiller uten å logge inn og får kvittering på skjermen og på e-post.
- **Oppfølging:**
  - laget ser oppsummering per produkt (til innkjøp) og per selger;
  - hver bestilling kan merkes Ny, Betalt eller Levert;
  - alt kan lastes ned som fil.
- **Ingen betaling i appen:** betaling skjer utenfor Lagtid.
- **Sletting:** bestillingene slettes automatisk en stund etter salget.

### Utleie
- **Forespørsel:** hvem som helst kan be om å leie klubbhus og møterom.
- **Priser:** klubben setter opp prispakker (for eksempel hel helg eller per time), medlemsrabatt og leievilkår.
- **Ledige tider:** de vises for den som vil leie.
- **Godkjenning:** baneansvarlig godkjenner, og tiden blir booket i kalenderen.

### Eksterne lag
- **Innlogging og søknad:** eksterne lag har egen innlogging, kan bare søke om tid på baner klubben har åpnet for dem, og søknadene må alltid godkjennes.
- **Rapport:** tiden de har brukt, vises i banebruk-rapporten, som grunnlag for faktura til dem.

### Banebruk og belegg
- **Banebruk:** treninger, timer og banetimer per lag på utvalgte baner og perioder, for eksempel høst og vinter, og den kan lastes ned som fil.
- **Belegg** *(ny, ikke publisert):*
  - hvor stor del av hver bane som er booket i åpningstiden, totalt og per ukedag, med fargekoder;
  - knappen «Oppsummer med AI» gir et sammendrag med forslag.

### Spillere og dommere
- **Spillerlister:** spillerne fra FIKS per lag, limt inn fra Excel. Lagleder melder fra om spillere som starter eller slutter.
- **Avkrysninger:** klubben velger hva som skal krysses av per spiller, for eksempel depositum for drakt, drakt levert og treningsavgift.
- **Dommerhonorar:**
  - klubben har en dommerliste med kontonummer og satser;
  - lagleder velger hvem som dømte hjemmekampen;
  - baneansvarlig godkjenner, skriver ut kvitteringer og laster ned en fil til nettbanken.

### Varsler og kalender
- **Varsler:** de kommer i appen, som push-varsel og som e-post ved viktige endringer, med påminnelse kl. 17 dagen før.
- **Kalenderlenker:** det finnes lenker per lag, per bane og for hele klubben, som kan abonneres på i mobilkalenderen.
- **Infoskjerm:** egen visning for TV i klubbhuset, på adressen `/c/<klubb>/skjerm`.

### Admin for klubben
Admin-sidene har disse fanene:
- Oversikt
- Stengte baner
- Baner og utstyr
- Lag
- Treningsønsker
- Dugnader
- Utleie
- Banebruk
- Rapport
- Spillere
- Dommere
- Prøvetrening
- Forslag
- Nøkler
- Sponsorer
- Personer
- Innstillinger
- Logg

Under Innstillinger ligger:
- klubbens navn, farger og logo;
- godkjenning av bookinger;
- garderober;
- timene kalenderen viser;
- påminnelser;
- samkjøring på lagsidene;
- abonnement;
- AI-nøkkel.

## AI i løsningen

| Funksjon | Hvem | AI-nøkkel | Hva som sendes |
|---|---|---|---|
| **AI-hjelp (chat)** i appen | Alle innloggede | Lagtids (Claude) | Spørsmålet, og den svarer ut fra brukerveiledningen. Grense: 40 spørsmål per bruker per dag. Samtalene lagres i 90 dager. |
| **Support-sak** fra chatten | Alle innloggede | – | Går til driftssiden, og et menneske svarer innen én virkedag |
| **AI-forslag** til fordeling av treningstider | Baneansvarlig | Klubbens egen | Lagnavn, banenavn og ønskede tider |
| **Importer med AI**: lag og baner fra innlimt tekst *(ny)* | Baneansvarlig | Klubbens egen | Teksten, med e-post og telefonnumre fjernet først. Ingenting lagres før baneansvarlig har sett over. |
| **Oppsummer med AI**: banebruk og belegg *(ny)* | Baneansvarlig | Klubbens egen | Banenavn, lagnavn og tall |

- **Klubbens egen AI-nøkkel** *(ny):*
  - klubben velger Claude, ChatGPT eller Gemini og legger inn API-nøkkelen under Innstillinger, og kan velge modell selv;
  - nøkkelen kan bare leses av serveren;
  - bruken betales av klubben hos leverandøren.
- **Lagtids nøkkel:** plattformadmin kan krysse av for at en klubb får bruke den, for eksempel en pilotklubb.
- **Grense:** AI-verktøyene kan brukes 200 ganger per klubb per dag med egen nøkkel, og 20 med Lagtids nøkkel.

## Pris, abonnement og drift

### Pris
- 249 kr i måneden, eller 1.245 kr for et halvår (betal for fem måneder, få seks). Prisene er inkludert mva, og alle funksjoner er med.
- Klubber som starter nå, er gratis til og med 30.06.2027 og må si fra innen 15.06.2027 hvis de ikke vil fortsette.
- Klubben får e-post om at gratisperioden slutter, 30 dager før.

### Abonnement *(nytt, ikke publisert)*
- **Selvregistrering:** en klubb registrerer seg på `/ny-klubb`. Man logger inn først, oppgir organisasjonsnummer, og blir baneansvarlig.
- **Status:** prøveperiode, aktiv, oppsagt eller «gratis avtale».
- **Gratis avtale:** varig gratis bruk, satt per klubb (for eksempel Hønefoss). Klubben faktureres aldri og får ingen varsler.
- **Klubbens side:** under Innstillinger kan klubben si opp eller angre, og endre fakturakontakt og organisasjonsnummer.
- **Oppsigelse:**
  - månedlig løper ut måneden;
  - halvår løper ut perioden hvis oppsigelsen kommer minst én måned før;
  - etter det kan klubben bare lese.
- **Ingen automatisk stenging:** ingenting blir sperret eller slettet automatisk når gratisperioden slutter.
- **Faktura:** den sendes forskuddsvis utenfor Lagtid. Halvårene følger sesongen (1. mars–31. august og 1. september–februar). Det er ingen betalingsløsning i appen.

### Driftssiden `/drift` (plattformadmin)
- **Klubber:** alle klubbene med abonnement, antall lag, personer og bookinger, og når de sist ble endret.
- **Potensiell inntekt** *(ny):* per år for klubbene som betaler, og spennet for dem i prøveperiode.
- **Abonnement:** opprette klubb og redigere abonnementet til hver klubb.
- **Fakturagrunnlag:** per måned, og det kan lastes ned som fil.
- **Saker:** support-saker, henvendelser fra kontaktskjemaet på nettsiden og AI-samtaler, med status og svar.

### Nettsiden lagtid.no
- Produktside med funksjoner, dugnad, treningsønsker, pris og kontaktskjema. Kontaktskjemaet sender til driftssiden og på e-post.
- «Start gratis» går til registreringen.
- Det finnes en åpen demo med en oppdiktet klubb («Eksempel IL»).

## Personvern og sikkerhet
- **Data per klubb:** dataene ligger under hver klubb, og sikkerhetsreglene hindrer at én klubb ser en annen klubbs data.
- **Lite data om barn og foreldre:** det samles inn så lite som mulig. Dugnadspåmelding og bestilling krever ikke innlogging, og påmeldinger og bestillinger slettes automatisk etter en frist.
- **AI og personopplysninger:** AI-funksjonene sender ikke personopplysninger. Importen fjerner e-post og telefonnumre først.
- **Bare lesing:** når en klubb bare kan lese, stopper både sikkerhetsreglene og serveren alle endringer.

## Det som ikke finnes (mulige hull)
- **Innlogging:** bare Google eller e-postlenke. Det finnes ikke Vipps, BankID, Microsoft eller Apple.
- **Betaling:** det er ingen betaling i appen, verken for abonnement, utleie eller salgsdugnad. Det finnes heller ingen Vipps-integrasjon.
- **Varsler:** det sendes ikke SMS.
- **Idretter:** bare fotball.no er koblet til. Det finnes ikke håndball, ski eller andre forbund.
- **Personvern:**
  - klubben kan ikke eksportere eller slette alle dataene sine selv;
  - vilkår og databehandleravtale er ikke skrevet ferdig.
- **AI:** treningstider kan ikke importeres med AI, bare lag og baner.
- **App og språk:** det er ingen egen app i App Store eller Google Play, og ingen engelsk versjon.
- **Ikke laget ennå:** egen cup eller turnering, og påmelding til fotballskole og camper.
- **Salgsdugnad:** det er ingen lagerstyring eller grense per produkt, og ingen bilder av produktene.
- **Ikke testet:** ChatGPT og Gemini er ikke prøvd med ekte nøkler.

## Status og det som gjenstår
- **Ikke publisert ennå:** alt som er merket *ny* ovenfor ligger klart, men er ikke publisert. Det publiseres når app.lagtid.no er koblet.
- **Domener:**
  - lagtid.no lager sertifikat nå;
  - app.lagtid.no må kobles i Firebase og legges til som godkjent domene for innlogging;
  - www.lagtid.no og videresending av midtsirkel.no er ikke satt opp.
- **E-post:** sending fra lagtid.no-adresse (oppsett av Resend) er ikke gjort.
- **GitHub-innstillinger:** `APP_URL`, `VITE_APP_HOST`, `CONTACT_EMAIL`, `PLATFORM_ADMINS` og `ANTHROPIC_API_KEY` må settes.
- **Firebase-betaling:** prøveperioden på Blaze-planen slutter 9. mars 2027, og betalingsplanen må oppgraderes innen da.
- **Repoet:** kildekoden ligger i et åpent repo og bør gjøres privat.
- **Nettsiden:** prissiden sier «Ingen binding». Ordet «binding» skulle ikke brukes i produktet, så teksten bør vurderes.
