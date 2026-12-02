# SKV Preview

Öppna en pull request från `AntonafSegerstad/skv`, förhandsvisa hela appen och kör egna tester mot samma commit. Kontrollpanelen är gjord för att köras på workshopledarens dator.

## Starta

1. Installera Node.js 24, Git och Docker. På Windows och macOS startar du Docker Desktop med Linux-containrar.
2. Logga in i Git via exempelvis Git Credential Manager. Kontrollera att `git ls-remote https://github.com/AntonafSegerstad/skv.git` fungerar med ditt GitHub-konto.
3. Kör `node preview/server.mjs` från repots rot och öppna [kontrollpanelen](http://127.0.0.1:4177/).
4. Ange exempelvis **1** och klicka på **Öppna PR**. Öppna hela sidan i en ny flik om du vill testa den i full bredd. Klicka på **Öppna PR** igen efter en push för att hämta den nya versionen.

PR-versionen hämtas från GitHubs `refs/pull/<nummer>/head`. Kontrollpanelen visar den commit som byggdes. Ett misslyckat bygge lämnar den föregående previewn öppen. **Stäng** tar bort den aktiva appcontainern. Ctrl+C stänger kontrollpanelen och städar den aktiva previewn.

## Kör tester

| Val | Vad du kan testa |
| --- | --- |
| **UI-test · Playwright** | Skriv ett CommonJS-test med `node:test` och `require('playwright')`. Öppna `process.env.BASE_URL` med Chromium och använd Playwright för att klicka, fylla i fält och verifiera vad sidan visar. |
| **Tekniskt test · Node.js** | Skriv ett ES-modultest med `node:test`. Anropa API via `process.env.BASE_URL` eller importera kod direkt från PR-versionen, exempelvis `./src/check-compatibility.mjs`. |
| **Kör repots tester** | Kör PR-versionens `npm test` om det finns, annars `node --test`. Repots testsvit körs med nätverket avstängt. Använd ett eget tekniskt test för anrop till den aktiva previewn. |

Båda editorerna har ett exempel och sparar ditt senaste utkast i webbläsaren. Utdata och godkänt eller underkänt visas under editorn. UI- och API-tester använder den öppna appinstansen och kan påverka dess tillstånd, till exempel varukorgen. Öppna PR:n på nytt för en tom appinstans.

## Appformat

Workshopappen ska lyssna på `0.0.0.0:3000` i containern. Previewn startar `npm start` om det finns, annars `node server.mjs`. Checka in `package-lock.json` om appen behöver npm-beroenden. `npm run build` körs om scriptet finns. Appen körs med skrivskyddat filsystem och kan skriva temporära filer i `/tmp`. Appens egna anrop till exempelvis produkt-API:t går via dess vanliga adresser.

Använd kontrollpanelen för workshopkod du har behörighet att köra. PR- och testkod körs i Docker utan GitHub-inloggning eller monterade värdkataloger. Appen och egna UI- och API-tester har nätverksåtkomst så att workshoppens produkt-API kan användas. Previewn publiceras på en lokal port.
