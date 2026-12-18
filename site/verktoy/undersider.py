# Lager undersidene på lagtid.no (banebooking, dugnad osv.) med felles topp og bunn fra index.html.
# Kjør: python3 site/verktoy/undersider.py  (fra rotmappen). Endre tekstene her, ikke i HTML-filene.
import re, html, json
import os
root=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
idx=open(root+'index.html').read()
header=idx[idx.index('<header class="pad">'):idx.index('</header>')+9]
header=header.replace('href="#top"','href="/"')
for a in ['kalender','dugnader','kamper','sesongstart','personvern','kontakt']:
    header=header.replace(f'href="#{a}"',f'href="/#{a}"')
header=header.replace('href="#pris"','href="/pris"')
footer=idx[idx.index('<footer class="pad">'):idx.index('</footer>')+9]
logo_head=idx[idx.index('<link rel="icon"'):idx.index('<link rel="stylesheet" href="/stil.css">')+len('<link rel="stylesheet" href="/stil.css">')]

PAGES={}
def page(slug,title,desc,h1,lead,body,img=None):
    PAGES[slug]=(title,desc,h1,lead,body,img)

START='''<div class="acts"><a class="btn" href="https://app.lagtid.no/ny-klubb">Start gratis</a><a href="/demo/">Prøv demoen</a></div>
<p class="note" style="margin-top:12px">Gratis for alle klubber til 1. juli 2027. Du trenger ikke betalingskort.</p>'''

page('banebooking',
 'Banebooking for idrettslag – book baner og haller | Lagtid',
 'Banebooking for idrettslag: lagledere booker hel, halv eller kvart bane selv, og det kan ikke bli dobbeltbooking. Gratis til 1. juli 2027.',
 'Banebooking for idrettslag',
 'Med Lagtid booker laglederne baner, haller og rom selv, fra mobilen. Klubben ser hele uka i én kalender, og systemet sjekker at tiden er ledig før bookingen lagres.',
 '''<h2>Slik booker en lagleder bane</h2>
<p>Laglederen velger lag, dato og tid, og så bane og del av banen. Baner kan deles i hel, halv og kvart, og en tegning av banen viser hvilke deler som er ledige. Mens laglederen velger, sier appen om tiden er ledig, og hva som ligger der hvis den er opptatt. Faste treninger bookes én gang med «Gjenta hver uke», og uker som er opptatt hoppes over.</p>
<p>Klubben velger om bookinger skal gå rett inn, eller om baneansvarlig skal godkjenne dem først. Lag fra andre klubber kan søke om tid på baner klubben har åpnet for dem, og de søknadene må alltid godkjennes.</p>
<h2>Ingen dobbeltbooking</h2>
<p>To lag kan ikke få samme bane til samme tid. Kontrollen skjer på serveren, ikke bare i appen, så det holder også når to lagledere booker samtidig.</p>
<h2>Banekalenderen for hele klubben</h2>
<ul>
<li>Dag, uke eller måned, fordelt på baner eller på lag.</li>
<li>Farger per aldersgruppe, og egne farger for kamper, forespørsler og stengte baner.</li>
<li>Boksen «Ledige tider» viser hvor det er plass samme dag.</li>
<li>Kalenderen og lagsidene er åpne uten innlogging, så spillere og foreldre kan se treningstidene.</li>
<li>Lagets kalender kan abonneres på i Google-, Outlook- eller iPhone-kalenderen.</li>
</ul>
<h2>Kamper og stengte baner</h2>
<p>Hjemmekampene hentes fra fotball.no hver natt og holder av banen. Krasjer en trening med en kamp, eller stenger baneansvarlig en bane for snø eller vedlikehold, merkes bookingen «Må flyttes», og laget får varsel med knappen «Finn ny tid».</p>
<h2>Endre og frigi</h2>
<p>Laglederen kan endre tid for én gang, frigi en tid laget ikke trenger, eller frigi resten av en serie. På PC kan egne økter dras til ny tid rett i kalenderen. Alle endringer logges, så baneansvarlig ser hvem som gjorde hva.</p>
<h2>Varsler</h2>
<p>Lagledere får varsel i appen, på e-post og som push på mobilen, og en påminnelse dagen før hvis klubben slår det på. En infoskjerm på TV-en i klubbhuset viser dagens bookinger og garderober.</p>
''','bilder/booking-mobil.jpg|390|664|Booking på mobil: valgt tid 18:30 til 20:00 på Kunstgress 2, halv B, med melding om at tiden er ledig.')

page('dugnad',
 'Dugnad i idrettslaget – påmelding og oppmøte | Lagtid',
 'Dugnad uten lister i chatten: klubben fordeler dugnader på lagene, og foreldre melder seg på fra mobilen uten å lage bruker.',
 'Dugnad i idrettslaget',
 'Lagtid samler dugnadene på ett sted. Klubben fordeler dugnader på lagene, foreldrene melder seg på fra lagsiden, og laglederen krysser av for oppmøte.',
 '''<h2>Klubben gir dugnader til lagene</h2>
<p>Baneansvarlig eller dugnadsansvarlig lager en dugnad med dato, tid, sted og oppgaver, for eksempel kiosk, billettsalg og vakt, og hvor mange som trengs til hver. Dugnaden kan gå til alle lag, en hel gruppe som alle barnelag, eller enkeltlag, med hvor mange hvert lag skal stille med.</p>
<p>Det finnes tre typer: salgsdugnad, kampdugnad og vanlig dugnad. En kampdugnad lages med ett trykk fra en hjemmekamp i kalenderen. Malen for laget fyller ut oppmøtetid og oppgaver.</p>
<h2>Foreldrene melder seg på selv</h2>
<p>Dugnadene vises på lagsiden og i kalenderen. Foreldre trykker «Meld deg på» ved oppgaven og skriver navnet sitt. De trenger ikke lage bruker eller laste ned noen app. Fulle oppgaver merkes, så alle ser hva som mangler. Den som har meldt seg på, kan melde seg av selv før dugnadsdagen.</p>
<h2>Lagleder har oversikten</h2>
<p>Laglederen ser hvem som har meldt seg på hver oppgave, og hvor mange laget har stilt med. Etter dugnaden krysser laglederen av for dem som møtte, også for dem som kom uten å melde seg på.</p>
<h2>Oppmøte per lag</h2>
<p>Klubben ser antall dugnader, påmeldte og oppmøte per lag for året, og kan laste ned en navneliste til rapportering.</p>
<h2>Salgsdugnad med bestillingsside</h2>
<p>Ved salg av for eksempel dopapir eller tennbriketter lager laget en bestillingsside med produkter og priser. Hver selger får sin egen lenke å dele, og kjøperne bestiller uten å logge inn. Laglederen ser hva som er bestilt per produkt og per selger, og merker bestillinger som betalt og levert. Betaling skjer utenfor Lagtid, for eksempel med Vipps.</p>
<h2>Lite data om foreldrene</h2>
<p>Bare navnet til den voksne lagres, ikke barnets. Navnet ses bare av laglederen og baneansvarlig, og slettes automatisk et antall dager etter dugnaden som klubben velger.</p>
''','bilder/dugnad-lagside.jpg|922|703|Dugnader på lagsiden: rydding av garderober og en kampdugnad med oppgavene billettsalg, kiosk og vakt, hver med antall påmeldte og en knapp for å melde seg på.')

page('fordeling-av-treningstider',
 'Fordeling av treningstider i idrettslaget | Lagtid',
 'Fordel treningstider før sesongen: lagene sender ønsker med prioritet, klubben får et forslag og legger hele sesongen inn i kalenderen.',
 'Fordeling av treningstider',
 'Før hver sesong skal alle lag ha faste treningstider. Med Lagtid sender lagene ønskene sine i ett skjema, og klubben får et forslag til fordeling som kan justeres før alt legges inn i kalenderen.',
 '''<h2>1. Send ut en runde</h2>
<p>Baneansvarlig lager en runde med navn, periode og frist, velger hvor mange prioriteringer hvert lag kan gi (1 til 3) og maks antall økter i uka. Klubben velger hvilke lag som skal svare, og hvilke baner de kan ønske seg. Laglederne får varsel og e-post med lenke til skjemaet, og det går an å sende påminnelse til lag som ikke har svart.</p>
<p>Klubben kan stenge vanlig booking for lagledere i perioden, så ingen tar tider før fordelingen er ferdig.</p>
<h2>2. Lagene sender ønsker</h2>
<p>For hver økt velger laget dag, tid, bane og del av banen for 1., 2. og 3. prioritet. Alle ønskene samles i én tabell, og klubben ser hvilke lag som mangler.</p>
<h2>3. Få et forslag</h2>
<p>«Lag forslag» gir først alle lag 1. prioritet der det er plass, i lagrekkefølgen, og så 2. prioritet til dem som ikke fikk plass, og så videre. Klubben kan også bruke sin egen AI-konto hos Claude, ChatGPT eller Gemini til å veie ønskene mot hverandre og forklare valgene. Bare lagnavn, banenavn og tider sendes, ingen personopplysninger.</p>
<h2>4. Juster og legg inn</h2>
<p>Forslaget kan endres økt for økt. Kollisjoner mellom lag vises med en gang og må rettes før tidene lagres. Med ett trykk blir hver økt en ukentlig serie i kalenderen for hele perioden, og booking kan åpnes igjen for laglederne.</p>
<h2>Kampene kommer i tillegg</h2>
<p>Hjemmekampene hentes fra fotball.no hver natt. Krasjer en trening med en kamp, vinner kampen, og laget får beskjed om å finne en ny tid.</p>
<h2>Hvorfor ikke regneark?</h2>
<p>Et regneark sier ikke fra når to lag har fått samme bane, og tidene må skrives inn i en kalender etterpå. I Lagtid er ønsker, fordeling og kalender det samme systemet, og laglederne ser tidene sine på Min side med en gang.</p>
''','bilder/treningsonsker.jpg|1280|800|Fordeling av treningstider: hvert lag har fått dag, tid, bane og del av banen, og en melding viser hvilke lag som ikke fikk alt de ønsket.')

page('utleie-av-klubbhus',
 'Utleie av klubbhus og møterom for idrettslag | Lagtid',
 'Lei ut klubbhus og møterom: leietakere sender forespørsel fra nettet, og godkjent leie havner i klubbens kalender.',
 'Utleie av klubbhus og møterom',
 'Mange idrettslag leier ut klubbhuset til bursdager, møter og kurs. I Lagtid sender leietakere forespørsel fra en egen utleieside, og klubben godkjenner med ett trykk.',
 '''<h2>Utleiesiden</h2>
<p>Klubben velger hvilke lokaler som kan leies, for eksempel klubbhus, møterom eller sosialrom. Leietakeren velger lokale, dato og prispakke, skriver hva lokalet skal brukes til og godtar leievilkårene. Det trengs ingen innlogging. Lokaler som allerede er booket, kan ikke leies samme tid.</p>
<h2>Prispakker og medlemsrabatt</h2>
<p>For hvert lokale kan klubben legge inn pris per time eller dag, hva som er inkludert, og egne prispakker, for eksempel en helgepakke eller en pakke med faste tider. Klubben kan gi medlemmer rabatt i prosent. Tom pris betyr pris etter avtale.</p>
<h2>Godkjenning og svar</h2>
<p>Baneansvarlig får varsel om nye forespørsler, og ser lokale, tid, prispakke og pris. «Godkjenn og book» legger leien inn i kalenderen og sender svar til leietakeren på e-post. Klubben kan også avslå med en melding.</p>
<h2>Vilkår og betaling</h2>
<p>Klubben skriver sine egne leievilkår, kan lenke til en kontrakt, og beskriver hvordan leien betales. Selve betalingen skjer utenfor Lagtid.</p>
<h2>Samme kalender som banene</h2>
<p>Utleie ligger i samme kalender som treninger og kamper, så det blir ikke dobbeltbooking av klubbhuset. Klubben kan også legge inn utstyr som minibuss, telt og kioskvogn, som lagene booker på samme måte som en bane.</p>
<h2>Hvorfor samle utleie i samme system?</h2>
<p>Når utleie styres på e-post og telefon, er det lett å glemme at en trening eller et møte allerede ligger i klubbhuset. I Lagtid ser alle i klubben de samme tidene, og en forespørsel som krasjer med noe annet, får beskjed med en gang. Leietakeren får svar på e-post, og baneansvarlig slipper å holde styr på avtaler i innboksen.</p>
<p>Utleiesiden er en vanlig lenke klubben kan legge på nettsiden sin eller dele i sosiale medier. Den vises først når klubben har skrevet leievilkår og åpnet minst ett lokale for utleie.</p>
<h2>Personvern</h2>
<p>Bare baneansvarlig ser forespørslene. Kontaktinformasjonen til leietakeren slettes automatisk 90 dager etter leiedatoen.</p>
''')

page('garderobefordeling',
 'Garderobefordeling og infoskjerm for idrettslag | Lagtid',
 'Fordel garderober per trening og kamp, og vis dagens baner og garderober på en infoskjerm i klubbhuset.',
 'Garderobefordeling og infoskjerm',
 'Hvilken garderobe skal bortelaget ha? I Lagtid fordeler baneansvarlig garderobene per booking, og alle ser fordelingen i kalenderen og på TV-en i klubbhuset.',
 '''<h2>Garderober per booking</h2>
<p>Klubben legger inn garderobene sine under innstillingene, for eksempel 1, 2, 3, 4 og Dommer. Når baneansvarlig åpner en trening eller kamp, velger hen én eller flere garderober. Garderoben vises på bookingen i kalenderen, på Min side for laglederen og på infoskjermen.</p>
<h2>Infoskjerm i klubbhuset</h2>
<p>Infoskjermen er laget for en TV eller skjerm i klubbhuset. Den viser klubbens navn og logo, dato og klokke, og dagens bookinger per bane, med del av banen og garderobe. Stengte baner vises som «Stengt». Skjermen oppdaterer seg selv, så den kan stå på hele dagen uten at noen rører den. Har klubben sponsorer, vises logoene deres etter tur nederst.</p>
<h2>Hva trengs</h2>
<p>Infoskjermen er en vanlig nettside, så en smart-TV med nettleser, en liten PC eller en strømmeboks med nettleser holder. Det trengs ingen innlogging, og skjermen viser bare lagnavn, baner og tider.</p>
<h2>Nøkler og tilgang</h2>
<p>Klubben kan også føre register over hvem som har nøkkel eller brikke til garderober, boder og dører, med dato utlevert og frist for å levere tilbake. Ved sesongslutt kan alle med nøkler få en påminnelse.</p>
<h2>Slik kommer dere i gang</h2>
<ol>
<li>Skriv inn garderobene under «Innstillinger» i Admin.</li>
<li>Åpne bookingene i kalenderen og velg garderober. Det tar noen sekunder per booking.</li>
<li>Åpne infoskjermen på TV-en i klubbhuset, og la den stå på.</li>
</ol>
<p>Lagledere og trenere ser garderoben på bookingen sin, så de kan si fra til spillerne før de kommer. Bortelag og dommere kan se det på skjermen når de kommer inn døra.</p>
<h2>Del av banebookingen</h2>
<p>Garderobefordeling og infoskjerm er en del av Lagtid, sammen med banebooking, kamper fra fotball.no, dugnader og fordeling av treningstider. Alt er med i den samme prisen.</p>
''','bilder/kalender-uke.jpg|1280|800|Ukekalender for Kunstgress 1 med treninger for barne-, ungdoms- og voksenlag og kamper i ulike farger.')

page('pris',
 'Pris på Lagtid – 249 kr i måneden for hele klubben',
 'Lagtid koster 249 kr i måneden inkl. mva. for hele klubben, med alle funksjoner. Gratis til 1. juli 2027.',
 'Pris: 249 kr i måneden for hele klubben',
 'Lagtid har én pris for alle klubber, uansett hvor mange baner, lag og medlemmer dere har. Alle funksjoner er med.',
 '''<h2>Prisen</h2>
<ul>
<li>249 kr i måneden, inkl. mva.</li>
<li>Eller 1.245 kr for et halvår, inkl. mva.: betal for fem måneder og få den sjette gratis.</li>
<li>Gratis til 1. juli 2027 for klubber som starter nå. Du trenger ikke betalingskort.</li>
</ul>
<h2>Dette er med</h2>
<ul>
<li><a href="/banebooking">Banebooking</a> med hel, halv og kvart bane, og kamper fra fotball.no</li>
<li><a href="/dugnad">Dugnader</a> med påmelding for foreldre og oppmøte per lag</li>
<li><a href="/fordeling-av-treningstider">Fordeling av treningstider</a> før sesongen</li>
<li><a href="/utleie-av-klubbhus">Utleie av klubbhus</a> og møterom</li>
<li><a href="/garderobefordeling">Garderobefordeling</a> og infoskjerm</li>
<li>Spillerlister, dommerhonorar, nøkler, prøvetrening, sponsorer og rapport til kommunen</li>
<li>Support i appen: AI-chat som svarer med en gang, og et menneske innen én virkedag når chatten ikke strekker til</li>
</ul>
<h2>Vilkår</h2>
<p>Faktura sendes forskuddsvis. Halvår følger sesongen: 1. mars–31. august og 1. september–28. februar. Vil dere ikke fortsette etter gratisperioden, si fra innen 15. juni 2027. Vi tar kontakt i juni og hører hvordan det går.</p>
<p>Det er ingen nivåer, og ingen telling av baner, lag eller medlemmer.</p>
<h2>Kom i gang</h2>
<p>Registrer klubben på et par minutter. Du blir baneansvarlig, og en veiviser hjelper deg å legge inn baner, lag og lagledere. Vil dere heller ha hjelp, setter vi opp klubben fra deres egne lister. <a href="/#kontakt">Ta kontakt</a>.</p>
''')

for slug,(title,desc,h1,lead,body,img) in PAGES.items():
    url=f'https://lagtid.no/{slug}'
    fig=''
    if img:
        src,w,h,alt=img.split('|')
        fig=f'<figure><img class="shot" src="/{src}" width="{w}" height="{h}" loading="lazy" alt="{html.escape(alt)}"></figure>\n'
    others=''.join(f'<li><a href="/{s}">{PAGES[s][2]}</a></li>' for s in PAGES if s!=slug)
    ld={"@context":"https://schema.org","@type":"WebPage","name":title,"url":url,"inLanguage":"nb","description":desc,
        "isPartOf":{"@type":"WebSite","name":"Lagtid","url":"https://lagtid.no/"}}
    crumbs={"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[
        {"@type":"ListItem","position":1,"name":"Lagtid","item":"https://lagtid.no/"},
        {"@type":"ListItem","position":2,"name":h1,"item":url}]}
    doc=f'''<!DOCTYPE html>
<html lang="nb">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:locale" content="nb_NO">
<meta property="og:site_name" content="Lagtid">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:image" content="https://lagtid.no/bilder/kalender-uke.jpg">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{json.dumps(ld,ensure_ascii=False)}</script>
<script type="application/ld+json">{json.dumps(crumbs,ensure_ascii=False)}</script>
<script src="/samtykke.js" defer></script>
{logo_head}
</head>
<body>

{header}

<main class="sub pad">
  <div class="wrap">
    <p class="crumb"><a href="/">Lagtid</a> › {html.escape(h1)}</p>
    <h1>{html.escape(h1)}</h1>
    <p class="lead">{lead}</p>
    {START}
    {fig}{body}
    <h2>Les også</h2>
    <ul class="more">{others}<li><a href="/">Alt om Lagtid</a></li></ul>
    {START}
  </div>
</main>

{footer}
</body>
</html>
'''
    open(root+slug+'.html','w').write(doc)
    words=len(re.sub(r'<[^>]+>',' ',lead+body).split())
    print(slug, len(title), len(desc), words)
