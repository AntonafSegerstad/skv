# Kretsverket – PC-byggare

En lokal Node.js-webbplats med 90-talsdesign. Webbplatsen hämtar katalogen
från API:t och kontrollerar komponenters kompatibilitet.

## Starta lokalt

1. Öppna terminalen i projektmappen.
2. Kör `node server.mjs`.
3. Öppna `http://localhost:3000`.

Om port 3000 används kan du välja en annan port i PowerShell:
`$env:PORT=3001; node server.mjs`.

## Kör tester

Kör `node --test`.

Senaste lokala kontroll, 2026-12-03: 12 av 12 automatiska tester passerade.

## Katalog-API

`GET /api/catalog` returnerar alla sju produktkategorier. API:t läser
`data/runtime-catalog.json` för varje anrop. Den filen skapas automatiskt från
`data/catalog.json` när servern startar första gången. Seedfilen ändras inte.

Ändra eller lägg till en produkt i `data/runtime-catalog.json`. Klicka sedan
på **Hämta katalog på nytt** i webbplatsen. Klienten behöver inte byggas om.

## Känd begränsning

Katalogen saknar fullständig data för SATA- och M.2-anslutningar. Därför visas
lagringskontrollen som **ej verifierad** och slutförande blockeras. Detta följer
det godkända beslutet att okänd lagringsdata inte får räknas som kompatibel.

Ingen order, varukorg, betalning eller kundpris ingår.
