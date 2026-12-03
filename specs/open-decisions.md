# Öppna beställarbeslut
Föreslagen baseline, att godkänna före implementation:
- En komponent per kategori; separat grafikkort obligatoriskt även vid integrerad grafik.
- CPU-kylning utanför omfattningen eftersom katalogen saknar kylare.
- GPU-utrymme och PSU-effekt: strikt större än enligt katalogens ordalydelse.
- Lagring: katalogen saknar fullständig information om SATA och M.2-gränssnitt per plats. Beställaren behöver godkänna eventuell komplettering eller förenklad verifieringsregel. Utan detta kan vissa byggen inte godkännas.
- Inget fastställt försäljningspris; marginal och moms kräver separat beslut om kundpriser ska visas.
- API skapas under processen; GET /api/catalog är föreslaget gemensamt kontrakt. Hosting och datalagring väljs i planeringsfasen. Nya produkter ska kunna publiceras utan frontendändring.
- Referensbilder läggs in av beställaren.
