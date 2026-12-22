# Acab – skuldlista (webbapp / PWA för iPhone + Android)

Samma app som Android-versionen i `~/workspace/projects/acab/`, men som
installierbar webbapp (PWA) så den funkar på **iPhone och Android**.
En riktig iOS-app kräver Mac/Xcode och App Store/TestFlight – det här är
vägen som fungerar utan det: lägg den på hemskärmen, den öppnas som en
app och fungerar offline.

Svenskt gränssnitt, mörkt tema, valuta SEK. Inga beroenden, ingen server
för själva listan – all data stannar krypterad på enheten.

## Funktioner

- **Skulder:** två listor – ”Är skyldiga mig” (grönt) och ”Jag är
  skyldig” (rött) – plus avslutade/noll, snabböversikt in/ut/netto,
  sök, lägg till person med valfritt startbelopp.
- **Totalt:** total skuld IN, total skuld UT, netto med förklaring,
  staplar in mot ut och fördelning per person.
- **Personvy:** saldo med tydlig text, `+500` (skyldig dig mer) /
  `−500` (avbetalning eller du skyldig), snabbknappar, anteckning,
  historik med datum och löpande saldo, radera post, nollställ
  (motpost, historiken behålls), byt namn, radera person.
- **PIN + kryptering:** PIN/lösenord 6–32 tecken (siffror och/eller bokstäver; gammal kort PIN låser fortfarande upp men appen uppmanar att byta) sätts första gången och krävs
  **varje öppning**; appen låser sig när den lämnar förgrunden.
  Hela listan lagras AES-256-GCM-krypterad (WebCrypto) med nyckel
  härledd från PIN via PBKDF2-HMAC-SHA256, 120 000 iterationer.
  Fel PIN ger växande spärrtid (5 → 15 → 30 → 60 → 120 s).
  Byt PIN i Inställningar. **Glömd PIN går inte att återställa.**
- **Säkerhetskopia:** Inställningar → ”Skicka säkerhetskopia nu” delar
  den krypterade `.acab`-filen via telefonens delningsmeny (välj Mail,
  skicka till dig själv) – på iPhone/Android med Web Share. Saknas
  delning laddas filen ner och ett mailutkast öppnas (bilagan läggs
  till manuellt). Appen visar banner om det gått över en vecka sedan
  senaste backupen. Import i Inställningar med backupens PIN ersätter
  listan – återställning vid tappad/ny telefon.
- **Samma backupformat som Android-appen** (verifierat åt båda hållen):
  en `.acab`-fil från Android kan importeras här och tvärtom. Flytta
  alltså listan mellan iPhone och Android via backupfilen i mailen.

## Installera på iPhone

Appen måste först ligga på en **HTTPS-adress** (se Publicera nedan).
Sedan:

1. Öppna adressen i **Safari** (måste vara Safari, inte Chrome).
2. Tryck på **Dela**-knappen (fyrkanten med pil upp).
3. Välj **Lägg till på hemskärmen** → **Lägg till**.
4. Öppna Acab från hemskärmen och sätt din PIN-kod.
5. Gå till Inställningar, spara din e-post och skicka en första
   backup direkt. Kontrollera att mailet med bilagan kom fram.

## Installera på Android

1. Öppna HTTPS-adressen i **Chrome**.
2. Meny (⋮) → **Installera appen** / **Lägg till på startskärmen**.
3. Öppna Acab, sätt PIN, spara e-post, skicka testbackup.

(Android har också den riktiga APK:n i `~/workspace/projects/acab/` –
välj en av dem som huvudapp och flytta listan med backupfilen.)

## Publicera (hosting)

Filerna i den här mappen är hela appen – statiska filer, ingen
byggsteg. Lägg dem på valfri HTTPS-hosting, t.ex.:

- **GitHub Pages:** skapa ett repo, lägg filerna i roten,
  Settings → Pages → branch `main`. Adressen blir
  `https://<konto>.github.io/<repo>/`.
- Eller Netlify/Vercel/Cloudflare Pages: dra och släpp mappen.

OBS: adressen ska helst vara privat/dold för andra (den innehåller
ingen data – listan finns bara krypterad på telefonen – men vem som
helst som öppnar länken får en tom Acab). Byt inte adress efteråt:
data lagras per adress i webbläsaren, ny adress = tom lista
(backupfilen räddar flytten).

## Ärliga gränser

- **Ingen bakgrundsnotis på iPhone** som Android-appens veckonotis.
  Webbappar på iOS får inte köra schemalagda påminnelser på samma
  sätt – därför banner i appen om backupen är över en vecka gammal.
  Tips: lägg en återkommande påminnelse i iPhones Påminnelser-app.
- **iOS kan rensa webbdata** om appen inte används på länge
  (Safari städar lagring för webbplatser som inte besöks; installerade
  hemskärmsappar klarar sig bättre, men det är ingen garanti).
  **Veckobackupen till mailen är därför viktig** – den är räddningen.
- E-post skickas inte automatiskt i bakgrunden från ditt konto;
  delningsmenyn öppnas och du väljer Mail + Skicka. Appen kan inte
  se om du faktiskt skickade – ”senaste backup” markeras när
  delningen öppnas.
- Ingen synk mellan enheter – backupfilen via e-post är flyttvägen.
  Använd en enhet som huvudlista åt gången.
- Kräver HTTPS (eller localhost) för kryptering (WebCrypto),
  offline-läge (service worker) och installation.
- Inte testad på fysisk iPhone ännu – PIN-flöde, delning till Mail
  och import behöver första test där.

## Tester

`node test/core.test.js` – 7 tester: beloppstolkning/format,
saldo/totaler/netto, kryptering roundtrip/fel PIN/manipulerad fil,
base64, importvalidering, spärrtid och backup-påminnelse.
Kompatibiliteten med Android-formatet är dessutom verifierad med en
oberoende implementation åt båda hållen.
