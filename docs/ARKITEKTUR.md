# Arkitektur

## Oversikt

```
Nettleser (React-PWA) ──les──▶ Firestore (offentlig lesing av kalender)
        │                          ▲
        └──kall──▶ Cloud Functions ┘  (all booking, kampsynk, varsler)
                       │
          fotball.no ◀─┘ (iCal per lag, hver natt)
```

- **Lesing:** Webappen leser baner, lag og bookinger direkte fra Firestore med sanntidsoppdatering. Banekalenderen er offentlig.
- **Booking:** All oppretting, frigiving og godkjenning av bookinger går gjennom Cloud Functions. Bare der kan reglene for dobbeltbooking håndheves.
- **Oppsett:** Baneansvarlig (admin) skriver oppsett direkte (baner, lag, personer, invitasjoner, sperringer). Sikkerhetsreglene i `firestore.rules` begrenser hvem som kan skrive hva.

## Datamodell

```
clubs/{clubId}                         Klubb: navn, farge, bookingMode, garderober, visningstider
  fields/{fieldId}                     Bane: navn, parts (1|2|4), matchNames, active, order, favorite, resource (utstyr)
  teams/{teamId}                       Lag: navn, group, icalUrl, matchBlockMinutes, warmupMinutes, matchParts
  teamPages/{teamId}                   Lagsiden, offentlig del: sections (tekst, lenker, datoer)
  teamPagesInternal/{teamId}           Lagsiden, intern del: bare for innloggede i klubben
  members/{uid}                        Tilgang: role (admin|leader), teamIds
  invites/{email}                      Invitasjon som blir medlemskap ved første innlogging
  bookings/{bookingId}                 Booking (se under)
  slots/{fieldId}_{part}_{slotIndex}   Lås per banedel per kvarter → bookingId
  closures/{id}                        Stengt bane/banedel i en periode
  players/{id}                         Spiller: teamId, navn, fødselsår, avkrysninger, request (add|remove)
  referees/{id}                        Dommer med kontonummer (bare admin)
  internal/referees                    Bare navnene på aktive dommere, så lagledere kan velge
  refereePayouts/{id}                  Dommer på en kamp til utbetaling: sats, beløp, status
  trainingRounds/{id}                  Runde med treningsønsker: periode, frist, lag, baner, status, fordeling (plan)
  trainingWishes/{roundId}_{teamId}    Lagets ønsker: antall økter, 1./2./3. prioritet (dag, tid, bane, andel), kommentar
  dugnadSellers/{id}                   Selger i salgsdugnad: fornavn, lag, solgt antall (lenken bruker ID-en)
  dugnadOrders/{id}                    Bestilling fra bestillingssiden: kjøper, produkter, sum, status (slettes etter salget)
  keys/{id}                            Nøkkel/brikke: hva den går til, hvem som har den (holderUid), frister (admin; innehaver ser sin)
  trialRequests/{id}                   Prøvetrening: barn, fødselsår, foresatt, kontakt, lag, leaderUids (slettes etter 90 dager)
  suggestions/{id}                     Forslagskassen: forslag, valgfritt navn og e-post, status (slettes etter ett år)
  sponsors/{id}                        Sponsor: navn, logo (data-URL), nettside, teamIds (tom = hele klubben). Offentlig
  awayMatches/{id}                     Bortekamp fra kampsynken (bare kampinfo). Offentlig
  rides/{id}                           Samkjøring: kamp, tilbyr/trenger, fornavn, plasser, kommentar. Offentlig, ryddes etter kampen
  meta/sync                            Status for siste kampsynk
  log/{id}                             Endringslogg
billing/{clubId}                       Abonnement og fakturakontakt (baneansvarlig og driftssiden leser, bare funksjoner skriver)
contactMessages/{id}                   Henvendelse fra kontaktskjemaet på nettsiden (bare driftssiden)
supportTickets/{id}                    Supportsak fra appen, med eventuell samtale med AI-hjelpen (bare driftssiden)
helpChats/{id}                         Samtale med AI-hjelpen: klubb, rolle og meldinger, ingen navn (slettes etter 90 dager)
helpUsage/{uid}                        Antall spørsmål til AI-hjelpen i dag (bare funksjoner)
users/{uid}                            E-post, navn, clubs-kart (vedlikeholdes av funksjon)
  notifications/{id}                   Varsler i appen
  tokens/{fcmToken}                    Enheter for push-varsler
```

### Booking

| Felt | Forklaring |
|---|---|
| `fieldId`, `parts` | Bane og banedeler. 4-delt bane: 0 = A øvre, 1 = B øvre, 2 = A nedre, 3 = B nedre |
| `start`, `end` | UTC-millisekunder, alltid hele kvarter |
| `day` | Lokal dato i Oslo (`YYYY-MM-DD`), brukes til dagsvisning |
| `status` | `confirmed`, `pending`, `conflict` (må flyttes), `cancelled` eller `rejected` |
| `kind`, `source` | `training`, `match` eller `event`, og `manual` eller `fiks` |
| `seriesId` | Felles id for ukentlige serier |
| `lockerRooms`, `note` | Garderober og merknad |

## Lagsiden

Hvert lag har en side på `/c/{klubb}/lag/{lagId}`, og alle lag er listet på `/c/{klubb}/lag`. Siden er åpen for alle, så lenken kan deles med spillere og foreldre.

- **Faste treningstider** regnes ut fra ukentlige serier (`shared/schedule.ts`).
- **De neste to ukene** viser treninger, kamper og datoer fra lagsiden (f.eks. dugnader) i én liste.
- **Hjemmekamper** og **kalenderlenke** for laget.
- **Seksjoner** som lagleder (for eget lag) eller baneansvarlig legger inn: `text`, `links` og `dates` (dugnader, foreldremøter, cuper). Nye typer kan legges til senere. Appen hopper over typer den ikke kjenner.

Hver seksjon er enten offentlig eller intern. De lagres i hvert sitt dokument (`teamPages` og `teamPagesInternal`), fordi Firestore-regler gjelder hele dokumenter. `pos` holder rekkefølgen på tvers av de to. Redigeringen advarer mot å legge personopplysninger om barn i offentlige seksjoner.

## Dugnader

Klubben gir dugnader til lagene (`clubs/{clubId}/dugnads`). Logikken ligger i `shared/dugnad.ts`.

- **Typer:** salgsdugnad, kampdugnad og annen dugnad (`kind: sale | match | other`).
- **Lag:** `teamIds` er lagene som har fått dugnaden. `perTeam` sier valgfritt hvor mange hvert lag skal stille med, og kan fordeles jevnt ut fra totalt antall (`splitCount`).
- **Oppgaver:** `roles` er oppgaver med antall, f.eks. Kiosk 3 og Billettsalg 2.
- **Kampdugnad:** lages fra en hjemmekamp i kalenderen. Malen for laget (`Club.dugnadTemplates`, f.eks. én for herrenes og én for damenes A-lag) gir oppmøtetid regnet fra avspark og oppgavene. Dugnaden peker på kampen med `matchBookingId`.
- **Visning:** lagsiden henter dugnadene med `teamIds array-contains` + `day` (egen indeks). Min side bruker `array-contains-any` for lagleders lag (høyst 30). Kalenderen viser dugnadene i perioden i en egen «Dugnad»-rad (uke), i dagsrutene (måned) og over banene (dag); med et lag valgt bare det lagets. Lagets iCal-lenke (`/ical/{klubb}/team/{lag}.ics`) tar også med dugnadene.
- **Personvern:** dugnaden inneholder ingen navn, bare antall påmeldte (`taken` per oppgave, `takenByTeam` per lag). Skjemaet ber admin om ikke å skrive personopplysninger i beskjeden, fordi lagsidene er offentlige.

### Påmelding for foreldre

- Foreldre melder seg på en oppgave fra lagsiden eller kalenderen, **uten å logge inn**. Det går via Cloud Function `dugnadSignup` (`functions/src/dugnads.ts`), som i én transaksjon sjekker ledige plasser (`spotsLeft`: oppgavens antall og lagets antall) og oppdaterer tellerne.
- Påmeldingen lagres i `clubs/{clubId}/dugnadSignups` med bare navn (slik den påmeldte selv skrev det), lag og oppgave. Den kan **bare leses** av baneansvarlig og laglederne for laget (reglene sjekker `teamId`; lagleder spør derfor per lag). Ingen skriver direkte; reglene hindrer også admin i å endre tellerne.
- Avmelding (`dugnadCancel`): den påmeldte får en tilfeldig kode som lagres i nettleseren (bare SHA-256 av koden lagres i Firestore). Lagleder for laget og baneansvarlig kan også fjerne påmeldinger.
- **Oppmøte:** fra dugnadsdagen krysser lagleder av for hvem som møtte (`attended`, skrives direkte; reglene tillater bare det feltet). Min side viser dugnader de siste 30 dagene under «Registrer oppmøte». Lagleder kan også legge inn en som møtte uten å ha meldt seg på (`dugnadSignup` med `attended: true`, krever innlogging; da gjelder ikke antall plasser).
- **Rapport:** Admin → Dugnader viser oppmøte per lag for et år (`attendanceByTeam`) og kan laste ned navnelisten som CSV, f.eks. til rapportering til stiftelser.
- **Sletting:** hver påmelding får `deleteAfter` = dugnadens dato + klubbens lagringstid (`Club.dugnadKeepDays`, 7–400 dager, standard 30; settes under Admin → Dugnader). En ukentlig jobb (`cleanupDugnadSignups`) sletter det som er utløpt, med én collection group-spørring over alle klubber. Påmeldingene slettes også når dugnaden slettes (`onDugnadDeleted`). Endret lagringstid gjelder nye påmeldinger.
- Når admin endrer en dugnad, lagres den i en transaksjon som tar med tellerne. Et lag som har påmeldte, kan ikke tas bort før påmeldingene er fjernet.

## Utleie

Hvem som helst kan be om å leie lokaler klubben leier ut (klubbhus, møterom o.l.) på `/c/{klubb}/leie`. Logikken ligger i `functions/src/rental.ts` og `shared/rental.ts`.

- **Oppsett:** `Field.rental` (Admin → Baner og rom) sier om lokalet leies ut, med antall personer, hva som er inkludert, og prispakker (`RentalOption`: fast pris eller timepris med minstepris, hvilke ukedager leien kan starte, faste tider, antall dager (maks 3) og hvor tidlig den kan bestilles). Uten pakker brukes timepris og dagspris (tak). `Club.rental` (Admin → Utleie) har leievilkårene, valgfri kontraktslenke, kort tekst, betalingsinformasjon og medlemsrabatt i prosent. Siden vises først når vilkår finnes og minst ett lokale leies ut.
- **Forespørsel** (`rentalRequest`, uten innlogging): sjekker at pakken passer datoen (`optionErrors`) og at faste tider stemmer, at tiden er ledig og ikke stengt, regner pris (`optionPrice`/`rentalPrice`, med `withDiscount` når leietaker oppgir medlemskap), lagrer i `clubs/{clubId}/rentalRequests` (bare baneansvarlig kan lese), varsler baneansvarlige og sender kvittering på e-post. Leietaker må godta vilkårene; versjonen (`termsVersion`) lagres.
- **Behandling** (`reviewRental`): godkjenning lager vanlige bookinger (`kind: event`, «Utleie: …») med hele lokalet, én per dag (`splitByDay`), så tiden blir opptatt. Feiler én, trekkes de andre tilbake. Leietaker får svar på e-post med pris og vilkår eller kontraktslenke (krever e-post satt opp, se DRIFT.md; ellers sier appen fra).
- **Personvern:** navn, e-post, valgfri mobil og formål. Slettes 90 dager etter leiedatoen (`RENTAL_KEEP_DAYS`) av den samme ukentlige jobben.
- Betaling og signering av kontrakt skjer utenfor appen. Betalingsinformasjonen sendes med bekreftelsen.

## Endre én booking i en serie

`moveBooking` endrer tid, bane og banedel for én booking. Den beholder id og `seriesId`, så resten av serien er urørt, og «Frigi resten av serien» virker som før. Lukene byttes i én transaksjon: nye luker må være ledige eller allerede tilhøre bookingen, og gamle som ikke trengs lenger, slettes. Endres datoen, lagres opprinnelig dato i `seriesDay`. Status blir `pending` når klubben krever godkjenning (eller laget er eksternt), ellers som før. Garderober nullstilles når tiden eller banen endres. Konflikter («må flyttes») bruker samme funksjon. Kamper fra fotball.no flyttes ikke her.

`moveSeries` flytter denne og alle senere ganger i en serie til ny tid, bane og banedel. Velges en annen dato, flyttes alle gangene like mange dager. Først sjekkes alle gangene (stengte baner, låste perioder og andre bookinger). Er noen opptatt, flyttes ingenting, og appen viser hvilke. Sier brukeren ja, kalles funksjonen igjen med `skipBusy`, og de opptatte gangene blir som før. Hver gang flyttes i sin egen transaksjon med samme kode som `moveBooking` (`applyMove`), og de siste gangene flyttes først når serien flyttes fremover i tid.

I kalenderen kan bookinger dras med mus (`web/src/components/useBookingDrag.ts`, brukt i `DayCalendar` og ukevisningen med tidsakse i `RangeViews`). Midt på flytter, kantene (7 px) endrer start eller slutt, i hele kvarter. I ukevisningen finnes dagen under musa via `data-day` på cellen i samme rad (`data-row`), så økta bare flyttes mellom dager, ikke til en annen bane. Etter bekreftelse lagres endringen med `moveBooking`. Berøring brukes ikke til dra (det ville stjålet rullingen). Der brukes «Endre tid».

Importen av treningstider (`import-setup.mjs --trainings`) regner alle ganger som finnes i en serie som ferdige, også frigitte og flyttede (via `seriesDay`), så en fil som kjøres igjen ikke lager dem på nytt.

## Eksterne lag og banebruk

- `Team.external` merker lag fra andre klubber (`Team.org` = klubbens navn). Kontaktpersonen er vanlig lagleder for lagene sine. `createBooking` lar eksterne lag (når den som booker ikke er admin) bare booke baner med `Field.externalBooking`, og bookingen blir alltid `pending`, uansett `Club.bookingMode`.
- «Vi brukte ikke tiden»: `cancelBooking` på en booking som har vært, logges som `unused`. Bookingen blir `cancelled` og telles ikke i banebruken. Gjelder det et eksternt lag, varsles baneansvarlige.
- Min side viser bookinger fra de siste 14 dagene, så laget kan melde fra i etterkant.
- **Banebruk** (Admin → Banebruk): `Club.usageReport` har baner og perioder (hele dager, maks 12). Siden henter bookingene én gang (ikke live) med `fieldId in […]` + `start`-intervall (eksisterende indeks), og `shared/usage.ts` teller bekreftede bookinger med lag per periode: økter, timer og banetimer (timer × andel av banen). Kamper telles ikke. CSV-nedlasting.

## Innlogging og Min side

Etter innlogging sendes lagledere rett til Min side (`landingPath` i `LoginPage.tsx`) når de ellers ville havnet på forsiden eller klubbens kalender. Baneansvarlige havner i kalenderen som før. Min side viser bookinger, dugnader (med påmeldte) og varsler for alle lederens lag, og `?lag=` viser ett av dem.
- **Tilgang:** alle kan lese, bare admin kan opprette, endre og slette.

## Favorittbaner

Baneansvarlig kan merke de mest brukte banene som favoritter (`favorite`). Klubber med mange baner, haller og rom får da en ryddig oversikt:

- **Kalenderen** viser bare favorittene som standard. Med «Alle baner» ser man alt. Valget huskes i nettleseren og kan lenkes med `?baner=alle` eller `?baner=favoritter`. Har det valgte laget noe på en annen bane, vises den banen også. Under kalenderen står det hvor mange bookinger som ligger på baner som ikke vises.
- **Visninger:** Kalenderen kan vise dag, uke (mandag–søndag) eller måned, fordelt på bane eller lag. Banevelgeren gir favoritter, alle baner eller én bane (`?baner=<id>`). I uke etter bane (og etter lag med ett lag valgt) står bookingene etter klokkeslett, med overlappende bookinger side om side (`?visning=dag|uke|maned&etter=bane|lag`). Valget huskes i nettleseren. Uke og måned henter bare det som trengs: ett lag (`teamId` + `start`), favorittbanene (`fieldId in` + `start`) eller alt i perioden (`day`). Det holder lesingene nede for klubber med mange baner. Trykker man på en dag, åpnes dagsvisningen.
- **Gruppefarger:** Lag og baner kan ha en gruppe (`Team.group`, `Field.group`). Lag kan i tillegg ha en fargegruppe (`Team.colorGroup`, f.eks. «8–9 år» eller «A-lag») som gir farge uten å endre sorteringen; uten fargegruppe brukes gruppen. Hver gruppe får en farge fra en fast palett i `shared/colors.ts` (kontrast minst 4.5:1). Admin kan velge farge per gruppe (`Club.groupColors`). Grupper uten valg får farge automatisk, og banegrupper unngår fargene lagene bruker.
- **Infoskjermen** viser favorittene, pluss andre baner som har noe den dagen.
- **Ny booking** viser favorittene som knapper og resten i en nedtrekksliste.

Har klubben ingen favoritter, vises alle baner som før.

## Slik hindres dobbeltbooking

Hver booking eier ett dokument i `slots/` per banedel per kvarter. En helbane-trening 17:30–19:00 på en 4-delt bane eier for eksempel 4 × 6 = 24 luker.

Bookingen og lukene opprettes i én transaksjon med `create()`. Hvis én eneste luke finnes fra før, feiler hele transaksjonen. To bookinger kan derfor aldri overlappe på samme banedel, uansett hvor mange som trykker samtidig.

Bare `confirmed` og `pending` holder luker. Når en booking frigis, avslås eller må flyttes, slettes lukene dens i samme transaksjon som statusen endres.

## Kampsynk fra fotball.no

Hvert lag kan ha en kalenderlenke (iCal) fra fotball.no. Hver natt kl. 03 (og når admin trykker «Hent kamper nå») skjer dette:

1. Kalenderen hentes og leses (`shared/ical.ts`).
2. **Hjemmekamp:** En kamp regnes som hjemmekamp når «sted» inneholder ett av banens *kampnavn* (`matchNames`). Lengste treff vinner.
3. **Reservert tid:** fra `warmupMinutes` før avspark, i `matchBlockMinutes` minutter, rundet til hele kvarter. Lag med `matchParts` (for eksempel småbanekamper) reserverer bare de delene.
4. **Samme kamp:** Hver kamp får en fast booking-id ut fra lag og UID i kalenderen, så endringer oppdaterer samme booking.
5. **Kamp vinner over trening:** Bookinger som står i veien merkes `conflict`, mister lukene sine, og lagleder og admin varsles.
6. **Fjernede kamper:** Kamper som har forsvunnet fra kalenderen settes til `cancelled`. Dette hoppes over hvis kalenderen var tom, så en feil hos fotball.no ikke sletter sesongen.
7. **Bortekamper:** Kamper med et sted som ikke passer noen bane, de neste 60 dagene, lagres i `awayMatches` til samkjøring (`shared/rides.ts`). Bare nye eller endrede kamper skrives, så en vanlig natt koster én lesing per lag. Slås av med `Club.carpool.enabled = false`.

## Spillerlister og dommerhonorar

- **Spillere** (`players`): klubben limer inn spillerlisten fra FIKS (Admin → Spillere, kopiert fra Excel). `shared/referee.ts` (`parsePlayerList`) kjenner igjen kolonnene Navn eller Fornavn/Etternavn, Fødselsdato/Fødselsår og Lag, og beholder bare fødselsåret. Spillere som finnes fra før, hoppes over. Det er ingen direkte kobling mot FIKS.
- Lagleder ser og krysser av på lagets liste (lagsiden). Hva det krysses for, velger klubben i `Club.rosterChecks` (for eksempel depositum for drakt, drakt levert, treningsavgift). Lagleder kan ikke endre navn, bare melde inn ny spiller (`request: 'add'`) eller be om fjerning (`request: 'remove'`). Baneansvarlig kvitterer når det er gjort i FIKS. Reglene håndhever overgangene.
- **Dommere:** `referees` (navn, kontonummer, valgfri e-post) kan bare leses av admin. Når listen lagres, skrives `internal/referees` med bare id og navn, som alle innloggede i klubben kan lese.
- **Utbetaling** (`refereePayouts`): lagleder registrerer dommer på en hjemmekamp (eller «annen kamp»), med sats fra `Club.refereeFees`. Dommer utenfor listen får navn og kontonummer på selve registreringen, og lagleder for laget kan se det. Status `new` → `approved` → `paid` (eller `rejected`). Lagleder kan endre og slette bare mens den er ny. Admin skriver ut kvitteringer per dommer, laster ned CSV (navn, kontonummer, beløp, melding) og markerer som utbetalt.
- Uten satser vises ikke dommerkortet, så klubber som ikke vil bruke det, slipper.
- **Personvern:** spillerlisten har bare navn, fødselsår, valgfri posisjon og om spilleren er «ute» en periode (ikke fødselsdato, kontaktinfo, foresatte eller årsaken til at spilleren er ute, siden skade og sykdom er helseopplysninger). Kontonumre ser bare baneansvarlig, bortsett fra dommere utenfor listen. Baneansvarlig kan slette en hel spillerliste når laget legges ned. Utbetalinger beholdes som regnskapsbilag (bokføringsloven, 5 år) og slettes ikke automatisk.

## Treningsønsker og fordeling

Før en sesong lager baneansvarlig en runde (Admin → Treningsønsker) med periode, frist, hvilke lag som skal svare,
hvilke baner de kan ønske, hvor mange prioriteringer (1–3) og maks økter i uka. Funksjonen `notifyTrainingRound`
sender varsel og e-post til laglederne (eller påminnelse til dem som ikke har svart). Lagleder fyller inn skjemaet
på `/c/{klubb}/onsker/{runde}` og lagrer direkte i `trainingWishes`. Reglene sjekker at runden er åpen, at laget er med,
og grensene for økter og prioriteringer.

**Bookingsperre:** `clubs/{id}.bookingLock {from, to?, note?}` stenger booking og flytting for lagledere i perioden
(sjekkes i `createBooking` og `moveBooking`). Baneansvarlig kan fortsatt booke. Sperren settes fra runden og kan oppheves
når tidene er lagt inn.

**Fordeling:** `functions/src/shared/allocation.ts` har rene funksjoner som brukes både i appen og i funksjonene:
`suggestPlan` gir først alle lag 1. prioritet der det er plass (i lagrekkefølgen), så 2. prioritet for resten osv.,
og til slutt delvis plass. `planConflicts` finner overlapp, og `seriesFor` regner ut ukentlige serier i perioden.
Baneansvarlig justerer, lagrer (`plan` på runden) og trykker «Opprett treningstider», som kaller `createBooking`
med `repeatWeeks` per økt. Tider som kolliderer med eksisterende bookinger, listes opp.

**AI-forslag (valgfritt):** Klubben legger inn egen API-nøkkel for Claude, ChatGPT eller Gemini (`setClubAiKey`). Nøkkelen ligger i `clubSecrets/{clubId}`, som reglene stenger for alle klienter, og `aiSettings/{clubId}` (lesbar for baneansvarlig) har bare leverandør, modell og de siste fire tegnene. Leverandørene ligger bak ett grensesnitt i `functions/src/aiProviders.ts` (`askJson`). Lagtids egen nøkkel brukes bare for klubber der driftssiden har krysset av for det (`billing.platformAi`).
 `suggestTrainingPlanAI` sender lag-ID, lagnavn, bane-ID, banenavn og ønskede tider
til Anthropic (modell `claude-opus-5-5`, strukturert JSON-svar, server-side fallback til annen modell ved overbelastning).
Ingen personopplysninger sendes. Svaret kontrolleres før det vises: ukjente lag og baner, tider laget ikke har ønsket,
ugyldige banedeler og kollisjoner fjernes. Funksjonen er av når `ANTHROPIC_API_KEY` ikke er satt.

## Roller og tilgang

| Hvem | Kan |
|---|---|
| Alle | Se banekalender, infoskjerm og kalenderlenker |
| Lagleder | Booke og frigi for sine egne lag, se egne varsler, se spillerlisten og registrere dommer for egne lag |
| Baneansvarlig (admin) | Alt over for alle lag, godkjenne, stenge baner, fordele garderober, endre oppsett og personer |

Nye personer legges inn som invitasjon på e-postadresse. Første gang de logger inn med samme e-postadresse (Google eller e-postlenke, begge verifiserte), gjør funksjonen `acceptInvites` invitasjonen om til medlemskap.

## Endringslogg

Admin → Logg viser endringer i klubben. Det som går via Cloud Functions (bookinger, godkjenning, kampsynk o.l.)
logges med `writeLog` der det skjer. Det som lagres rett fra appen (baner, lag, dugnader, nøkler, tilganger,
invitasjoner, spillere og åpning av stengte baner) logges av triggerne i `functions/src/audit.ts`, som ser hvem som
gjorde endringen. Tekstene lages i `shared/audit.ts`. Spillernavn skrives aldri i loggen, og mange spillerendringer
fra samme person på samme lag innen ti minutter slås sammen til én linje (f.eks. ved import).

Baner og lag kan slettes med `deleteUnused` bare hvis de aldri er brukt. Ellers deaktiveres de, så historikken henger sammen.

## Tid og sommertid

Alt lagres i UTC. `shared/time.ts` regner til og fra Europe/Oslo med `Intl`. Ukentlige serier regnes ut fra lokal dato og klokkeslett for hver uke, så en trening kl. 18:00 fortsatt er kl. 18:00 etter skiftet til sommertid.

## Flere klubber

Alle data ligger under `clubs/{clubId}`, og reglene sjekker medlemskap per klubb. En person kan være med i flere klubber. Nye klubber opprettes med `scripts/create-club.mjs`.

## Lagets egne dugnader og salgsdugnad

- Lagleder kan lage dugnader for eget lag (`ownerTeamId`, og bare det laget i `teamIds`). Reglene (`ownTeamDugnad`) sjekker at
  lagleder har laget, også ved endring og sletting.
- En salgsdugnad kan ha `shop`: produkter med pris, betaling, levering og siste dag. Laget legger inn selgere (bare fornavn) i
  `dugnadSellers`. Hver selger har lenken `/c/{klubb}/salg/{dugnad}/{selger}`; uten selger virker lenken bare når dugnaden
  gjelder ett lag.
- Kjøpere bestiller uten innlogging via Cloud Function `placeOrder`, som henter prisene fra dugnaden, lagrer bestillingen i
  `dugnadOrders` og teller opp per produkt (`sold`, `soldTotal`) og per selger. Laget ser bestillingene, setter status
  (ny, betalt, levert) og laster ned CSV. Logikken ligger i `shared/dugnadShop.ts`.
- Bestillingene slettes i den ukentlige ryddejobben, etter klubbens frist for dugnader regnet fra siste bestillingsdag.

## AI-verktøy for baneansvarlig

Bruker klubbens egen AI-nøkkel (se AI-forslag over), via `askJson` i `aiProviders.ts`.

- **Importer med AI** (`aiImport`): lag eller baner fra innlimt tekst. E-post og telefonnumre fjernes på serveren
  (`redactPersonal`) før teksten sendes. Svaret kontrolleres (`cleanTeamImport`, `cleanFieldImport`) og returneres;
  ingenting lagres før baneansvarlig har sett over og trykket «Legg til» (vanlige klientskrivinger, samme regler som skjemaene).
- **Belegg og oppsummering** (`aiUsageSummary`): belegg per bane, ukedag og time regnes ut i nettleseren (`occupancy`) fra
  bookingene rapporten allerede har hentet, så det blir ingen ekstra lesinger. Bare banenavn, lagnavn og tall sendes til AI.
- Bruken telles per klubb og dag i `aiUsage/{clubId}` (200 med egen nøkkel, 20 med Lagtids nøkkel). Alt ligger i `shared/aiTools.ts`.

## Utstyr, nøkler, prøvetrening, rapport, sponsorer og samkjøring

- **Utstyr og ressurser** er baner med `resource: true` og én del. De bookes som baner, men får ikke kamper og vises ikke på infoskjermen.
- **Nøkler** (`keys`): bare baneansvarlig skriver. Personen som har nøkkelen, ser den på Min side (`holderUid`). `remindKeys` sender varsel og e-post til alle som har nøkler ute, eller bare dem over fristen.
- **Forslagskassen** (`clubSuggestion`, uten innlogging): av som standard (`Club.suggestionBox`). Honningfelt og grense per klubb per dag (`meta/suggestionUsage`). Lagres uten uid, så anonyme forslag forblir anonyme. Baneansvarlig får varsel. Forslag til Lagtid (`submitSuggestion`) ligger i rotsamlingen `suggestions` og leses på driftssiden; ryddejobben filtrerer på `deleteAfter`, som bare klubbforslagene har.
- **Prøvetrening** (`trialRequest`, uten innlogging): honningfelt og grense per klubb per dag (`meta/trialUsage`). Lagene velges ut fra `Team.birthYears` og `Team.gender`. Laglederne lagres i `leaderUids`, så reglene kan gi dem lesetilgang med `array-contains`.
- **Rapport til kommunen** regnes ut i nettleseren (`shared/report.ts`) fra bookinger i perioden og spillerlistene. Ingen nye data lagres.
- **Sponsorer** (`sponsors`) er åpne for lesing og skrives bare av baneansvarlig. Infoskjermen følger endringer live; lagsiden leser én gang.
- **Samkjøring:** `rideAdd` og `rideCancel` (uten innlogging) sjekker at navnet bare er fornavn, og at kommentaren ikke har telefonnummer eller e-post. Koden for å fjerne eget innlegg lagres i nettleseren, og bare hashen lagres. Lagleder kan slette direkte. `rides` og `awayMatches` har `deleteAfter` og ryddes av den ukentlige ryddejobben.
