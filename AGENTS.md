# Regels voor dit product

De algemene regels staan in `AGENTS.md` van de repository `ai-company`. Lees die eerst. Heb je er geen toegang toe, meld dat dan en voer alleen uit wat hieronder staat.

- Schrijf nooit rechtstreeks naar `main`. Werk via een pull request en laat Dolf samenvoegen.
- Zet geen persoonlijke gegevens, wachtwoorden of sleutels in deze repository. Zij is openbaar.

## Technisch

- Starten: `python3 -m http.server` in de hoofdmap en open http://localhost:8000
- Testen: eenmalig `npm ci` en `npx playwright install chromium` in de map `test`, daarna `npm test`. Dezelfde test draait vanzelf bij elke pull request.
- Wat live gaat bij samenvoegen: alles op `main`, meteen, via GitHub Pages. De iPads halen een nieuwe versie van het spel vanzelf op.
- Elk pakket in `pak/` heet in `index.html`, `sw.js` en `versie.json` met hetzelfde controlegetal: de eerste tien tekens van de SHA-256. Wijzig ze samen.
- De test opent het spel in Chrome zonder videokaart. Hij bewijst niet dat het op een iPad goed loopt, en test samen spelen en spelen zonder internet niet.

## Code Review Rules

- Controleer of elk criterium uit de pull request bewijs heeft.
