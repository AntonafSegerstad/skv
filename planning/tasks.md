# Implementation Tasks
Föreslagen uppgiftslista för planens godkännande. Skriv tester först inom varje implementationsuppgift. Markera DONE först efter verifiering.

| ID | Uppgift och krav | Beroenden | Tester och färdigkriterium | Status |
|---|---|---|---|---|
| KV-01 | Godkänn omfattning, lagringsregel och plan. FR-06, BR-07–11, KR-016, B01–B03, B11. | | Dokumenterade beslut ligger till grund för implementation och acceptans. | DONE |
| KV-02 | Bygg katalog-API och runtime-konfiguration. FR-07–08, NFR-04, KR-001, KR-037–038, KR-049. | KV-01 | HTTP-tester för seed, ändring, tillägg, tom katalog och fel passerar. Seedfilen bevaras. | DONE |
| KV-03 | Implementera kompatibilitetsmotor. FR-04–05, BR-01–12, KR-007–015, KR-017–018. | KV-01 | Enhetstester för samtliga regler, gränsfall, valordning och saknade fält passerar. | DONE |
| KV-04 | Bygg katalog, produktinformation och bygglista. FR-01–03, FR-07–08, NFR-04, KR-001–006, KR-037–038, KR-041, KR-051. | KV-02 | Webbläsartester verifierar visning, återhämtning, kvarvarande val samt uppdaterade och borttagna ID:n. | DONE |
| KV-05 | Visa kompatibilitet och koppla slutförandet till kontrollresultatet enligt beslut. FR-04–06, BR-09–10, KR-014–018. | KV-03, KV-04 | Testa konflikter, löst konflikt, ofullständigt bygge, ej verifierbart bygge och godkänt slutförande. | DONE |
| KV-06 | Tillämpa designspråk och verifiera tillgänglighet. NFR-01–03, NFR-05, tillämpliga krav i KR-053–065. | KV-04, KV-05 | Dator, mobil, tangentbord, förstoring, fokus, kontrast och statusmeddelanden verifieras. Se kvarstående kontroller i verifieringsrapporten. | IN_PROGRESS |
| KV-07 | Dokumentera start, konfiguration, testkörning och verifieringsresultat. | KV-02–06 | Acceptansscenarier, kravspårbarhet och Definition of Done är genomgångna. Brister finns dokumenterade. | DONE |
| KV-08 | Spärra inkompatibla alternativ i komponentväljarna. FR-09, BR-09, BR-11, NFR-05. | KV-03–05 | Testa båda valordningarna, återaktivering vid byte och borttagning samt kataloguppdatering och okänt lagringsstöd. | DONE |
| KV-09 | Tillåt slutförande med varning för ej verifierade kompletta byggen. FR-06, BR-10–11. | KV-05, KV-08 | Testa godkänt och ej verifierat slutförande samt spärr vid katalogfel, ofullständigt bygge och bekräftad konflikt. | DONE |
| KV-10 | Hantera flera lagringsenheter och flera identiska minneskit. FR-10–11, BR-07–08, BR-13–14. | KV-03–05, KV-08–09 | Testa unik porttilldelning, fyllning av alla minnesplatser, kapacitetsgränser, borttagning och kataloguppdatering. | DONE |
| KV-11 | Godkänn tilläggsplanen och leveransreglerna. KR-016, KR-019–023, KR-028–035, B04, B07, B09. | KV-10 | Omfattning, datum och princip för konfigurerad kapacitet dokumenterade. | DONE |
| KV-12 | Lägg till lagring, kundkonton och sessionshantering. FR-13, KR-019–023, KR-042–043, KR-046–050. | KV-11 | API-tester täcker återinloggning, utloggning, återanvändbar adress, dubbla konton och kundisolering. | DONE |
| KV-13 | Bygg en redigerbar varukorg och återanvänd datorbyggaren. FR-12, KR-003–006, KR-016–018 enligt senare BR-10-beslut, KR-041, KR-051–052. | KV-12 | API- och webbläsartester täcker gästvarukorg, överföring vid inloggning, redigering och borttagning. | DONE |
| KV-14 | Lägg till val av adress och leveransintervall samt atomär bokning. FR-14, KR-028, KR-033–035, KR-039–041, KR-044–045. | KV-12–13 | Två samtidiga försök på den sista platsen ger högst en ny bokning. Upprepad bekräftelse, fullbokade tider och valideringsfel testas. | DONE |
| KV-15 | Verifiera kundflödet och dokumentera driftkonfigurationen. NFR-01–05, KR-049–050, tillämpliga krav i KR-053–065. | KV-12–14 | Lokala kontroller på dator och mobil samt lagring verifieras. Manuell skärmläsargranskning och verifiering av den publika miljön återstår. | IN_PROGRESS |
