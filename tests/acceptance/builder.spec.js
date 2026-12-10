// Acceptanstester – ett test per krav/scenario. Körs på dator och mobil (projekten i playwright.config.js).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { ACCEPTANCE_STORE } from '../../playwright.config.js';

const SEED = new URL('../../data/Katalog.txt', import.meta.url);
const CATS = [['cpu', 'Processor'], ['gpu', 'Grafikkort'], ['motherboard', 'Moderkort'], ['ram', 'Minne (RAM)'], ['storage', 'Lagring'], ['psu', 'Nätaggregat'], ['case', 'Chassi']];
const label = Object.fromEntries(CATS);

// Seedprodukter (används endast i testerna, aldrig i klienten)
const OK_BUILD = { cpu: 'cpu-r5-9600x', motherboard: 'mb-b850-edge', ram: 'ram-ddr5-32gb-6000', storage: 'ssd-sn850x-2tb', gpu: 'gpu-rtx-5060-ti-16gb', psu: 'psu-1000w-plat', case: 'case-h7-flow' };
const seed = () => JSON.parse(readFileSync(SEED, 'utf8'));
const product = (cat, id) => seed()[cat].find((p) => p.id === id);
const nameOf = (cat, id) => { const p = product(cat, id); return `${p.vendor} ${p.model}`; };
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function openCategory(page, cat) {
  await page.locator('#category-list').getByRole('button', { name: new RegExp(`^\\s*${reEsc(label[cat])}`) }).click();
}
async function choose(page, cat, id) {
  await openCategory(page, cat);
  const name = reEsc(nameOf(cat, id));
  await page.getByRole('button', { name: new RegExp(`^(Välj|Byt till|Lägg till|Lägg till en till) ${name}$`) }).click();
}
async function chooseAll(page, sel) {
  for (const [cat, id] of Object.entries(sel)) await choose(page, cat, id);
}
async function expectBlocked(page, cat, id, reason) {
  await openCategory(page, cat);
  const btn = page.getByRole('button', { name: `Passar inte ${nameOf(cat, id)}` });
  await expect(btn).toBeDisabled();
  const card = page.locator('article', { has: btn });
  await expect(card.locator('.tag-bad')).toContainText(reason);
}
// Återställer ett bygge från sessionen (t.ex. sparat innan katalogen ändrades) – enda sättet att få en konflikt efter D-09.
async function restore(page, sel) {
  await page.evaluate((s) => sessionStorage.setItem('krets.selection', JSON.stringify(s)), sel);
  await page.reload();
  await expect(page.locator('#product-list article').first()).toBeVisible();
}
const slotOf = (page, cat) => {
  const exact = new RegExp(`^${reEsc(label[cat])}$`);
  return page.locator('#build-list > li').filter({ has: page.locator('.slot-cat', { hasText: exact }) });
};
const check = (page, ruleLabel) => page.locator('#check-list li', { hasText: ruleLabel });

test.beforeEach(async ({ page }) => {
  writeFileSync(ACCEPTANCE_STORE, readFileSync(SEED));
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Färdiga byggen'); // D-13: startvy
  await expect(page.locator('.preset-card').first()).toBeVisible();
});

test('KR-001/KR-002: alla sju kategorier och alla produkter i API-svaret går att hitta', async ({ page, request }) => {
  const api = await (await request.get('/api/catalog')).json();
  for (const [cat] of CATS) {
    await openCategory(page, cat);
    await expect(page.locator('#product-list > li')).toHaveCount(api.categories[cat].length);
    const first = api.categories[cat][0];
    await expect(page.locator('#product-list')).toContainText(first.model);
  }
});

test('Produktinformation: namn, tillverkare, specifikationer och pris inkl. moms visas', async ({ page }) => {
  const p = product('cpu', 'cpu-r5-9600x');
  await openCategory(page, 'cpu');
  const card = page.locator('article', { has: page.getByRole('heading', { name: p.model, exact: true }) });
  await expect(card).toContainText(p.vendor);
  await expect(card).toContainText(p.socket);
  await card.getByText('Alla specifikationer').click();
  await expect(card).toContainText('Stödda chipset');
  await expect(card).toContainText('Inbyggd grafik'); // D-14
  const kr = Math.max(1, Math.round((p.purchase_price_ore * 55 + 4000) / 400000)) * 100 - 1; // D-11
  await expect(card.locator('.price')).toHaveText(`${new Intl.NumberFormat('sv-SE').format(kr)} kr`);
});

test('KR-003/KR-006: vald processor visas i bygget och övriga kategorier är saknade', async ({ page }) => {
  await choose(page, 'cpu', 'cpu-r5-9600x');
  await expect(page.locator('#build-list')).toContainText(nameOf('cpu', 'cpu-r5-9600x'));
  await expect(page.locator('#build-list li.is-missing')).toHaveCount(5); // grafikkort valfritt (D-14)
  await expect(page.locator('#build-status')).toContainText('5 delar saknas');
  await expect(slotOf(page, 'gpu')).toContainText('Inget valt – processorns inbyggda grafik används');
});

test('KR-004: byte ersätter delen och kontrollen körs igen', async ({ page }) => {
  await choose(page, 'motherboard', 'mb-b850-edge');
  await choose(page, 'cpu', 'cpu-r5-9600x');
  await expect(check(page, 'Processorsockel')).toContainText('Godkänd');
  await choose(page, 'cpu', 'cpu-r7-9700x');
  await expect(page.locator('#build-list')).not.toContainText(nameOf('cpu', 'cpu-r5-9600x'));
  await expect(page.locator('#build-list')).toContainText(nameOf('cpu', 'cpu-r7-9700x'));
  await expect(check(page, 'Processorsockel')).toContainText('Godkänd');
});

test('KR-005/D-14: borttaget grafikkort försvinner och markeras saknat när processorn saknar inbyggd grafik', async ({ page }) => {
  await choose(page, 'cpu', 'cpu-intel-core-ultra-5-225f');
  await choose(page, 'gpu', 'gpu-rtx-5060-ti-16gb');
  await page.locator('#build-list').getByRole('button', { name: /^Ta bort grafikkort/ }).click();
  await expect(page.locator('#build-list')).not.toContainText(nameOf('gpu', 'gpu-rtx-5060-ti-16gb'));
  await expect(slotOf(page, 'gpu')).toContainText('Saknas – krävs eftersom processorn saknar inbyggd grafik');
});

test('D-09/KR-007/KR-008: moderkort med annan sockel och chipset kan inte väljas och orsaken förklaras', async ({ page }) => {
  await choose(page, 'cpu', 'cpu-r5-9600x');
  await expectBlocked(page, 'motherboard', 'mb-z890-tomahawk', /processorsockel, chipset/);
  await expect(page.locator('#build-list')).not.toContainText(nameOf('motherboard', 'mb-z890-tomahawk'));
  // byte till processor med annan sockel blockeras också när moderkortet är valt
  await choose(page, 'motherboard', 'mb-b850-edge');
  await expectBlocked(page, 'cpu', 'cpu-intel-core-ultra-9-285k', /processorsockel/);
});

test('KR-007/KR-014: konflikt i ett befintligt bygge förklaras och varukorgen blockeras', async ({ page }) => {
  await restore(page, { ...OK_BUILD, motherboard: 'mb-z890-tomahawk' });
  await expect(check(page, 'Processorsockel')).toContainText(/Konflikt.*AM5.*LGA1851/s);
  await expect(check(page, 'Chipset')).toContainText(/Konflikt.*Z890/s);
  await expect(page.locator('#build-list li.is-conflict')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Lägg i varukorg', exact: true })).toBeDisabled();
  await expect(page.locator('#cart-reasons')).toContainText('Konflikt (Processorsockel)');
});

test('KR-009: DDR5-moderkort och DDR5-minne godkänns', async ({ page }) => {
  await choose(page, 'motherboard', 'mb-b850-edge');
  await choose(page, 'ram', 'ram-ddr5-32gb-6000');
  await expect(check(page, 'Minnestyp')).toContainText('Godkänd');
});

test('KR-010: 250 W CPU + 575 W GPU kräver mer än 1170 W – 850 W kan inte väljas', async ({ page }) => {
  await choose(page, 'cpu', 'cpu-intel-core-ultra-9-285k');
  await choose(page, 'gpu', 'gpu-nvidia-asus-rog-astral-rtx5090-o32g');
  await expectBlocked(page, 'psu', 'psu-850w-gold', /strömförsörjning/);
  await restore(page, { cpu: 'cpu-intel-core-ultra-9-285k', gpu: 'gpu-nvidia-asus-rog-astral-rtx5090-o32g', psu: 'psu-850w-gold' });
  await expect(check(page, 'Strömförsörjning')).toContainText(/Konflikt.*otillräckligt.*1170 W/s);
});

test('KR-011: ITX-chassi kan inte väljas till ATX-moderkort', async ({ page }) => {
  await choose(page, 'motherboard', 'mb-b850-edge');
  await expectBlocked(page, 'case', 'case-cooler-master-nr200', /moderkortsformat/);
});

test('KR-012/KR-015: för kort chassi kan inte väljas; befintlig konflikt försvinner när chassit byts', async ({ page }) => {
  await choose(page, 'gpu', 'gpu-nvidia-asus-rog-astral-rtx5090-o32g');
  await expectBlocked(page, 'case', 'case-meshify-2', /grafikkortets längd/);
  await restore(page, { gpu: 'gpu-nvidia-asus-rog-astral-rtx5090-o32g', case: 'case-meshify-2' });
  await expect(check(page, 'Grafikkortets längd')).toContainText(/Konflikt.*341 mm/s);
  await choose(page, 'case', 'case-h7-flow');
  await expect(check(page, 'Grafikkortets längd')).toContainText('Godkänd');
  await expect(page.locator('#build-list li.is-conflict')).toHaveCount(0);
});

test('KR-013/KR-018: SATA-enhet när moderkortets SATA-stöd är okänt kan inte bedömas och blockerar varukorgen', async ({ page }) => {
  await chooseAll(page, { ...OK_BUILD, storage: 'samsung-870-evo-2tb' });
  await expect(check(page, 'Lagringsanslutning')).toContainText('Kan inte bedömas');
  await expect(page.locator('#build-status')).toContainText('kan inte bedömas');
  await expect(page.getByRole('button', { name: 'Lägg i varukorg', exact: true })).toBeDisabled();
  await expect(page.locator('#cart-reasons')).toContainText('sata_ports');
});

test('KR-017: ofullständigt bygge kan inte läggas i varukorgen och saknade delar anges', async ({ page }) => {
  await choose(page, 'cpu', 'cpu-r5-9600x');
  await expect(page.getByRole('button', { name: 'Lägg i varukorg', exact: true })).toBeDisabled();
  await expect(page.locator('#cart-reasons')).toContainText('Saknas: Moderkort, Minne (RAM)');
});

test('KR-016: komplett kompatibelt bygge markeras klart och läggs i varukorgen med samma komponenter', async ({ page }) => {
  await chooseAll(page, OK_BUILD);
  await expect(page.locator('#build-status')).toContainText('Klart! Bygget är komplett och kompatibelt.');
  const btn = page.getByRole('button', { name: 'Lägg i varukorg', exact: true });
  await expect(btn).toBeEnabled();
  await btn.click();
  await expect(page.locator('#toast')).toContainText('Bygget har lagts i varukorgen');
  await expect(page.locator('#cart-count')).toHaveText('1');
  await page.locator('#cart-button').click();
  const dialog = page.getByRole('dialog', { name: 'Varukorg' });
  for (const [cat, id] of Object.entries(OK_BUILD)) await expect(dialog).toContainText(nameOf(cat, id));
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#cart-button')).toBeFocused();
});

test('KR-037/KR-041: otillgängligt API ger begripligt fel, val finns kvar och ny hämtning fungerar', async ({ page }) => {
  await choose(page, 'cpu', 'cpu-r5-9600x');
  await page.route('**/api/catalog', (r) => r.abort());
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Katalogen kunde inte hämtas');
  await expect(page.locator('#build-list')).toContainText('Vald, visas när katalogen har hämtats');
  await expect(page.getByRole('button', { name: 'Lägg i varukorg', exact: true })).toBeDisabled();
  await page.unroute('**/api/catalog');
  await page.getByRole('button', { name: 'Försök igen' }).click();
  await expect(page.locator('#product-list > li')).toHaveCount(30);
  await expect(page.locator('#build-list')).toContainText(nameOf('cpu', 'cpu-r5-9600x'));
});

test('ogiltigt API-svar hanteras utan krasch eller falskt godkännande', async ({ page }) => {
  await page.route('**/api/catalog', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"foo":1}' }));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('ogiltiga data');
  await expect(page.locator('#product-list > li')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lägg i varukorg', exact: true })).toBeDisabled();
});

test('KR-038: giltig tom katalog visas som "Inga delar", inte som fel', async ({ page }) => {
  const empty = { meta: {}, categories: Object.fromEntries(CATS.map(([k]) => [k, []])) };
  await page.route('**/api/catalog', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(empty) }));
  await page.reload();
  await expect(page.locator('#catalog-message')).toContainText('Inga delar');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('KR-051: borttagen del i bygget ger fel och kan väljas om', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('krets.selection', JSON.stringify({ cpu: 'cpu-som-tagits-bort' })));
  await page.reload();
  await expect(page.locator('#build-list')).toContainText('Delen "cpu-som-tagits-bort" finns inte längre i katalogen');
  await expect(page.locator('#cart-reasons')).toContainText('cpu-som-tagits-bort');
  await choose(page, 'cpu', 'cpu-r5-9600x');
  await expect(page.locator('#build-list')).not.toContainText('cpu-som-tagits-bort');
});

test('FR-08: ny och uppdaterad produkt i API:ts datakälla syns och valideras efter ny hämtning, utan frontendändring', async ({ page }) => {
  await chooseAll(page, OK_BUILD);
  await expect(page.locator('#build-status')).toContainText('Klart!');
  const data = seed();
  data.case.push({ id: 'case-kretsverket-mini-2027', vendor: 'Kretsverket', model: 'Mini 2027', form_factor: 'ITX', supports_form_factors: ['ITX'], max_gpu_length_mm: 200, max_cpu_cooler_mm: 60, purchase_price_ore: 40000 });
  data.psu.push({ id: 'psu-kretsverket-kraft-2000', vendor: 'Kretsverket', model: 'Kraft 2000', wattage_w: 2000, form_factor: 'ATX 3.1', purchase_price_ore: 300000 });
  data.gpu.find((g) => g.id === OK_BUILD.gpu).length_mm = 500; // uppdaterad specifikation
  writeFileSync(ACCEPTANCE_STORE, JSON.stringify(data));
  await page.reload(); // kunden hämtar katalogen på nytt
  await expect(check(page, 'Grafikkortets längd')).toContainText(/Konflikt.*500 mm/s);
  // Den nya produkten syns och dess egenskaper används: ITX-chassit passar inte ATX-moderkortet
  await openCategory(page, 'case');
  const blocked = page.getByRole('button', { name: 'Passar inte Kretsverket Mini 2027' });
  await expect(blocked).toBeDisabled();
  await expect(page.locator('article', { has: blocked })).toContainText(/moderkortsformat, grafikkortets längd/);
  // En ny kompatibel produkt kan väljas
  await openCategory(page, 'psu');
  await page.getByRole('button', { name: 'Byt till Kretsverket Kraft 2000' }).click();
  await expect(page.locator('#build-list')).toContainText('Kretsverket Kraft 2000');
});

test('KR-054/KR-055: bygget kan hanteras med tangentbord och fokus följer med', async ({ page }) => {
  await page.locator('#category-list').getByRole('button', { name: /^\s*Processor/ }).focus();
  await page.keyboard.press('Enter');
  const select = page.getByRole('button', { name: `Välj ${nameOf('cpu', 'cpu-r5-9600x')}` });
  await select.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: `Ta bort ${nameOf('cpu', 'cpu-r5-9600x')} ur bygget` })).toBeFocused();
  await expect(page.locator('#live')).toContainText('Processor: AMD Ryzen 5 9600X är vald.');
});

test('KR-053/KR-059: inga automatiskt upptäckbara WCAG 2.2 A/AA-fel (tomt, konflikt och komplett bygge)', async ({ page }) => {
  const scan = async () => {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length} st – ${v.help}`)).toEqual([]);
  };
  await scan();
  await restore(page, { ...OK_BUILD, motherboard: 'mb-z890-tomahawk' });
  await openCategory(page, 'motherboard');
  await scan();
  await choose(page, 'motherboard', 'mb-b850-edge');
  await page.locator('#cart-button').click();
  await scan();
});

test('KR-058: ingen horisontell rullning vid 320 px bredd', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await chooseAll(page, { cpu: 'cpu-r5-9600x', gpu: 'gpu-rtx-5060-ti-16gb' });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('D-13: färdigt bygge kan läggas direkt i varukorgen', async ({ page }) => {
  const card = page.locator('.preset-card', { hasText: 'Gaming – 1440p' });
  await expect(card).toContainText('Kontrollerat: komplett och kompatibelt');
  await card.getByRole('button', { name: /^Lägg i varukorg/ }).click();
  await expect(page.locator('#toast')).toContainText('Gaming – 1440p');
  await expect(page.locator('#cart-count')).toHaveText('1');
  await page.locator('#cart-button').click();
  await expect(page.getByRole('dialog', { name: 'Varukorg' })).toContainText('Gaming – 1440p');
});

test('D-13: färdigt bygge kan anpassas – ersätter bygget efter bekräftelse', async ({ page }) => {
  await choose(page, 'cpu', 'cpu-r5-9600x');
  await page.locator('#category-list').getByRole('button', { name: /Färdiga byggen/ }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Anpassa Kraftpaket – 4K och kreativt arbete' }).click();
  await expect(page.locator('#build-status')).toContainText('Klart!');
  await expect(slotOf(page, 'ram').locator('.qty-value')).toHaveText('2 st');
  await expect(page.locator('#build-list')).not.toContainText(nameOf('cpu', 'cpu-r5-9600x'));
});

test('D-12: flera minnen kan läggas till tills minnesplatserna är fulla', async ({ page }) => {
  await choose(page, 'motherboard', 'mb-b850-edge'); // 4 minnesplatser
  await choose(page, 'ram', 'ram-ddr5-32gb-6000');
  await page.locator('#product-list').getByRole('button', { name: `Lägg till en till ${nameOf('ram', 'ram-ddr5-32gb-6000')}` }).click();
  await expect(slotOf(page, 'ram').locator('.qty-value')).toHaveText('2 st');
  await expect(check(page, 'Minnesplatser')).toContainText('4 av 4');
  await expectBlocked(page, 'ram', 'ram-ddr5-64gb-6000', /minnesplatser/);
  await page.getByRole('button', { name: `Ta bort en ${nameOf('ram', 'ram-ddr5-32gb-6000')}` }).first().click();
  await expect(slotOf(page, 'ram').locator('.qty-value')).toHaveText('1 st');
});

test('D-12: flera lagringsenheter i ett komplett bygge', async ({ page }) => {
  await restore(page, { ...OK_BUILD, storage: ['ssd-sn850x-2tb', 'samsung-990-pro-4tb'] });
  await expect(page.locator('#build-status')).toContainText('Klart!');
  await expect(check(page, 'Lagringsanslutning')).toContainText('2 av 4 M.2-platser');
});

test('D-14: bygge utan grafikkort med inbyggd grafik kan köpas', async ({ page }) => {
  const { gpu, ...noGpu } = OK_BUILD;
  await restore(page, noGpu);
  await expect(page.locator('#build-status')).toContainText('Klart!');
  await expect(check(page, 'Bildutgång')).toContainText('inbyggda grafik');
  await expect(check(page, 'Grafikkortets längd')).toContainText('Ej aktuell');
  await expect(page.getByRole('button', { name: 'Lägg i varukorg', exact: true })).toBeEnabled();
});

test('knappen "Hämta katalogen igen" finns inte', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Hämta katalogen igen' })).toHaveCount(0);
});

test('Byte av kategori tar kunden högst upp på sidan', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openCategory(page, 'cpu');
  // Från menyn efter att ha rullat ner i listan
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await openCategory(page, 'gpu');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Grafikkort');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  // Från byggpanelen ("Välj …" längst ner)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await slotOf(page, 'case').getByRole('button', { name: 'Välj chassi' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Chassin');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('D-12: antalsväljaren i byggpanelen ändrar antal och spärrar plus när platserna är fulla', async ({ page }) => {
  await choose(page, 'motherboard', 'mb-asrock-a620am-x'); // 2 minnesplatser
  await choose(page, 'ram', 'ram-ddr5-32gb-6000'); // 2 stickor → fullt
  const slot = slotOf(page, 'ram');
  await expect(slot.locator('.qty-value')).toHaveText('1 st');
  await expect(slot.getByRole('button', { name: /^Lägg till en till .*går inte: minnesplatser/ })).toBeDisabled();
  await slot.getByRole('button', { name: /^Ta bort en / }).click();
  await expect(slotOf(page, 'ram')).toContainText('Saknas');
  await expect(slotOf(page, 'ram').getByRole('button', { name: /Lägg till minne/ })).toBeFocused();
});
