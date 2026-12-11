# Lagtid – retningslinjer for utvikling

Lagtid (tidligere kalt Klubbhuset) utvikles i dette repoet. Første kunde er **Hønefoss BK (HBK)**, men løsningen
skal kunne **selges til andre klubber**. Alle endringer skal ta hensyn til det.

## Produktprinsipper

- **Ingen HBK-spesifikk kode.** Klubbnavn, farger, logo, baner, garderober, åpningstider,
  bookingregler o.l. hører hjemme i klubbens data/innstillinger (`clubs/{clubId}`), aldri i koden.
  HBK skal bare forekomme i testdata (`scripts/seed-emulator.mjs`, `web/preview/seed.js`),
  tester og eksempler i dokumentasjonen.
- **Data skilt per klubb.** Alt ligger under klubb-ID, og Firestore-reglene skal hindre at en
  klubb ser eller endrer en annen klubbs data. Nye samlinger og funksjoner må følge samme mønster.
- **Nye behov fra HBK lages som innstillinger** (med fornuftig standardverdi) når det er rimelig at
  andre klubber vil ønske noe annet, i stedet for å hardkode HBKs valg.
- **Ikke bare fotball for evig.** Kampsynk fra fotball.no er én kilde. Hold integrasjoner bak
  tydelige grensesnitt så andre idretter/forbund kan legges til.
- **Salgbar kvalitet:** profesjonell UI, universell utforming, fungerer godt på mobil,
  forståelige feilmeldinger, og ryddig onboarding av ny klubb (`scripts/create-club.mjs`,
  Admin-siden).
- **Personvern (GDPR):** behandler data om barn og foreldre. Samle inn minst mulig, og tenk på
  sletting/eksport og databehandleravtale ved nye datafelt.
- **Kostnad per klubb:** Firebase-bruk skal skalere greit med mange klubber (unngå tunge
  spørringer, unødvendige lesinger og planlagte jobber som går over alle klubber uten behov).
- **Lisens er proprietær.** Ikke legg inn avhengigheter med lisenser som hindrer salg (f.eks. GPL/AGPL).

## Praktisk

- Språk i UI, kommentarer og dokumentasjon: norsk (bokmål).
- Struktur, oppsett og kommandoer: se `README.md`, `docs/ARKITEKTUR.md` og `docs/DRIFT.md`.
- Kjør `npm test` og `npm run typecheck` før commit.
