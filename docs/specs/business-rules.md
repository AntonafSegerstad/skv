# Kretsverket – Business Rules
- **BR-01:** CPU.socket måste matcha motherboard.socket.
- **BR-02:** motherboard.chipset måste finnas i CPU.supported_chipsets. Normalisera AMD/Intel-prefix, exempelvis AMD B850 = B850.
- **BR-03:** motherboard.ram_type måste matcha RAM.ram_type.
- **BR-04:** PSU.wattage_w måste strikt överstiga (CPU.tdp_w + GPU.tgp_w + 150) × 1,20.
- **BR-05:** motherboard.form_factor måste finnas i case.supports_form_factors. Normalisera Micro-ATX/mATX och Mini-ITX/ITX. Utgå från uttryckligt stöd.
- **BR-06:** case.max_gpu_length_mm måste strikt överstiga GPU.length_mm.
- **BR-07:** lagring kräver en ledig anslutning med stöd för valt gränssnitt. NVMe kräver M.2 med NVMe-stöd; SATA kräver SATA. Saknad nödvändig information ger ej verifierad kontroll. Se öppna beslut.
- **BR-08:** komplett bygge definieras som exakt en produkt per kategori (sju kategorier).
- **BR-09:** kontrollera relevanta regler vid val, byte eller borttagning oberoende av valordning.
- **BR-10:** slutförande kräver komplett bygge och alla obligatoriska kontroller godkända. En ej verifierad lagringskontroll ska visas tydligt, men ska inte blockera slutförandet.
- **BR-11:** saknad information är inte bekräftad kompatibilitet; hitta inte på värden.
- **BR-12:** samma regler ska gälla alla produkter som API:t returnerar, oavsett när de lagts till. Använd egenskaper, inte hårdkodade produkt-ID:n.

BR-01–07 bygger på katalogens regler. Övriga är föreslagna tävlingsregler. Godkännande gäller endast de definierade kontrollerna, inte en garanti för fysisk kompatibilitet i alla avseenden.
