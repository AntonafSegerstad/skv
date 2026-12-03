# Kretsverket – Data & API Contract

## Datakälla
`data/catalog.json` är oförändrad ursprunglig JSON-katalog, version 1.0.0 (källa 2.1.1). API:t som skapas under processen är klientens styrande datakälla vid körning.

- `cpu`: 30 produkter i seedfilen
- `gpu`: 25 produkter i seedfilen
- `motherboard`: 16 produkter i seedfilen
- `ram`: 13 produkter i seedfilen
- `storage`: 15 produkter i seedfilen
- `psu`: 12 produkter i seedfilen
- `case`: 15 produkter i seedfilen
- Totalt: 126 initiala produkter. Antalet är inte ett permanent krav.

## API
- Föreslaget kontrakt: `GET /api/catalog` returnerar HTTP 200 och JSON med sju kategoriarrayer enligt seedfilen samt eventuell metadata.
- API:ts basadress konfigureras; lokal och publicerad miljö ska kunna använda respektive adress. Slutlig adress dokumenteras i README när API:t finns.
- API:t ska vara läsbart från webbplatsen (inklusive korrekt CORS om olika origins används).
- API-datakällan ska kunna utökas eller uppdateras oberoende av klienten. Ingen särskild skrivendpoint eller databasprodukt krävs.
- Vid ny hämtning ska klienten läsa aktuella data. Hantera cache så att nya produkter inte permanent döljs.
- Vid misslyckad hämtning eller ogiltig respons ska klienten visa fel och kunna försöka igen. Fabricera inte reservdata.
- Produkt-ID ska vara stabila och unika. Metadata är inte produkter. Klienten får inte förutsätta fasta ID:n eller antal.

## Gemensamma fält
`id`, `vendor`, `model`, `purchase_price_ore`.

## Kompatibilitetsfält
- CPU: `socket`, `supported_chipsets`, `ram_type`, `tdp_w`.
- GPU: `length_mm`, `tgp_w`.
- Motherboard: `socket`, `chipset`, `form_factor`, `ram_type`, `ram_slots`, `ram_max_gb`, `m2_slots`, `pcie_gen`.
- RAM: `ram_type`, `capacity_gb`, `kit`.
- Storage: `interface`, `form_factor`, `capacity_gb`.
- PSU: `wattage_w`, `form_factor`.
- Case: `form_factor`, `supports_form_factors`, `max_gpu_length_mm`, `max_cpu_cooler_mm`.

Saknade fält hanteras explicit. Ändra inte seedfilens produktvärden. Nya produkter ska följa samma kontrakt. Fält för detaljerad SATA- och M.2-kompatibilitet saknas delvis; besluta hur API:t ska kompletteras innan full verifiering krävs.

## Prisdata
`purchase_price_ore` är fiktivt inköpspris i svenska ören exklusive moms (239000 = 2390 SEK). Det är inte ett fastställt kundpris. Försäljningspris, marginal och moms kräver separat godkänd regel.

## Licens
TechFuelHQ PC Builder Parts Dataset (CC BY 4.0). https://techfuelhq.com/tools/pc-builder/ — katalogen har kompletterats med fiktiva inköpspriser för utvecklingsövningen.
