# Kretsverket – Business Rules
- **BR-01:** CPU.socket måste matcha motherboard.socket.
- **BR-02:** motherboard.chipset måste finnas i CPU.supported_chipsets. Normalisera AMD/Intel-prefix, exempelvis AMD B850 = B850.
- **BR-03:** motherboard.ram_type måste matcha RAM.ram_type.
- **BR-04:** PSU.wattage_w måste strikt överstiga (CPU.tdp_w + GPU.tgp_w + 150) × 1,20.
- **BR-05:** motherboard.form_factor måste finnas i case.supports_form_factors. Normalisera Micro-ATX/mATX och Mini-ITX/ITX. Utgå från uttryckligt stöd.
- **BR-06:** case.max_gpu_length_mm måste strikt överstiga GPU.length_mm.
- **BR-07:** varje vald lagringsenhet kräver en egen ledig anslutning med rätt gränssnitt och format. NVMe kräver M.2 med NVMe-stöd och rätt M.2-format. SATA kräver SATA. Fördela enheterna över anslutningarna oberoende av valordning. Otillräckligt antal matchande anslutningar ger konflikt när det kan fastställas. Okänt portstöd, okänd tillgänglighet eller okänd portdelning ger ej verifierad kontroll när det påverkar utfallet.
- **BR-08:** ett komplett bygge har exakt en processor, ett grafikkort, ett moderkort, ett nätaggregat och ett chassi. Det har minst en lagringsenhet och minst ett minneskit. Flera minneskit måste vara av samma katalogprodukt.
- **BR-09:** kontrollera relevanta regler vid val, byte eller borttagning oberoende av valordning.
- **BR-10:** för att spara ett bygge i varukorgen eller boka leverans krävs giltiga produkt-ID:n, en lyckad kataloghämtning och ett komplett bygge utan bekräftade konflikter. Ej verifierade kontroller visas med varning.
- **BR-11:** saknad information är inte bekräftad kompatibilitet; hitta inte på värden.
- **BR-12:** samma regler ska gälla alla produkter som API:t returnerar, oavsett när de lagts till. Använd egenskaper, inte hårdkodade produkt-ID:n.
- **BR-13:** multiplicera antalet identiska minneskit med antalet moduler per kit och jämför med moderkortets antal minnesplatser. Alla platser får användas.
- **BR-14:** multiplicera antalet identiska minneskit med kapaciteten per kit och jämför med moderkortets högsta minneskapacitet. Exakt maxkapacitet är tillåten. Saknade uppgifter för BR-13 eller BR-14 ger ej verifierad kontroll.
- **BR-15:** bokning avser en inloggad kund, en svensk leveransadress, en granskad varukorg och ett ledigt, framtida intervall den 24 december i svensk tid. Servern kontrollerar aktuell katalogdata.
- **BR-16:** bokning och platsräkning sker i samma transaktion. Samma bekräftelseförsök får samma bokningsnummer. Vid misslyckad bokning behåller kunden varukorgen.

BR-01–07 bygger på katalogens regler. Övriga är föreslagna tävlingsregler. Godkännande gäller endast de definierade kontrollerna, inte en garanti för fysisk kompatibilitet i alla avseenden.
