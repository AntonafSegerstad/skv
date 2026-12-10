import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test as base } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createApp } from '../../server.mjs';

const categories = ['Processor', 'Grafikkort', 'Moderkort', 'Minne', 'Lagring', 'Nätaggregat', 'Chassi'];
const keys = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case'];
const test = base.extend({
  serve: async ({}, use) => {
    const servers = [];
    try {
      await use(async options => {
        const server = createApp(options).listen(0, '127.0.0.1');
        servers.push(server);
        await once(server, 'listening');
        return 'http://127.0.0.1:' + server.address().port;
      });
    } finally {
      await Promise.all(servers.map(server => new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      })));
    }
  },
});

async function choose(page, category, id) {
  await page.getByLabel(category, { exact: true }).selectOption(id);
}

test('FR-01–07: select a complete build, replace a part, remove it and confirm', async ({ page, serve }, info) => {
  const origin = await serve();
  const response = await page.request.get(origin + '/api/catalog');
  const catalog = await response.json();
  await page.goto(origin);
  await expect(page.getByText('126 komponenter')).toBeVisible();
  for (const [index, category] of categories.entries()) {
    await expect(page.getByLabel(category, { exact: true }).locator('option')).toHaveCount(catalog[keys[index]].length + 1);
  }
  const chosen = [
    catalog.cpu.find(part => /Core Ultra 5 225/.test(part.model)),
    catalog.gpu.reduce((shortest, part) => part.length_mm < shortest.length_mm ? part : shortest),
    catalog.motherboard.find(part => part.model === 'B860 Pro RS'),
    catalog.ram[0], catalog.storage[0],
    catalog.psu.reduce((strongest, part) => part.wattage_w > strongest.wattage_w ? part : strongest),
    catalog.case.find(part => part.supports_form_factors.includes('ATX') && part.max_gpu_length_mm > 358),
  ];
  const complete = page.getByRole('button', { name: 'Lägg i varukorg' });
  await expect(complete).toBeDisabled();
  for (const [index, category] of categories.entries()) await choose(page, category, chosen[index].id);
  await expect(page.getByRole('heading', { name: 'Komplett kompatibelt bygge' })).toBeVisible();
  await expect(page.getByText('Sockel', { exact: true }).first()).toBeVisible();
  await page.screenshot({ fullPage: true, path: info.outputPath('komplett-bygge.png') });
  const replacement = catalog.cpu.find(part =>
    part.id !== chosen[0].id && part.socket === chosen[0].socket && part.supported_chipsets.includes('B860'));
  await choose(page, 'Processor', replacement.id);
  await expect(page.getByLabel('Processor', { exact: true })).toHaveValue(replacement.id);
  await expect(complete).toBeEnabled();
  await auditAccessibility(page);
  await choose(page, 'Processor', chosen[0].id);
  await expect(page.locator('#issues')).not.toContainText(/olika socklar/);
  await page.getByRole('button', { name: 'Ta bort grafikkort' }).click();
  await expect(complete).toBeDisabled();
  await choose(page, 'Grafikkort', chosen[1].id);
  await complete.click();
  await expect(page.getByText('Bygget lades i varukorgen.')).toBeVisible();
});

test('FR-09: incompatible products are disabled in either selection order and re-enabled on removal', async ({ page, serve }) => {
  const origin = await serve();
  const catalog = await (await page.request.get(origin + '/api/catalog')).json();
  await page.goto(origin);
  await expect(page.getByText('126 komponenter')).toBeVisible();
  const amdCpu = catalog.cpu.find(part => part.socket === 'AM5');
  const board = catalog.motherboard.find(part => part.model === 'B860 Pro RS');
  const cpuOption = page.getByLabel('Processor', { exact: true }).locator('option[value="' + amdCpu.id + '"]');
  const boardOption = page.getByLabel('Moderkort', { exact: true }).locator('option[value="' + board.id + '"]');
  await expect(cpuOption).toBeEnabled();
  await expect(cpuOption).toHaveCSS('font-weight', '700');
  await choose(page, 'Moderkort', board.id);
  await expect(cpuOption).toBeDisabled();
  await expect(cpuOption).toHaveCSS('font-weight', '400');
  await expect(cpuOption).toHaveText(/Inkompatibel/);
  const processor = page.getByLabel('Processor', { exact: true });
  const explanation = page.locator('summary').filter({ hasText: /Spärrade alternativ för processor/ });
  await processor.focus();
  await page.keyboard.press('Tab');
  await expect(explanation).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(explanation.locator('..').getByText(/Ryzen 5 9600X.*olika socklar/)).toBeVisible();
  await explanation.click();
  await expect(explanation.locator('..').getByText(/Ryzen 5 9600X.*olika socklar/)).toBeHidden();
  await page.getByRole('button', { name: 'Ta bort moderkort' }).click();
  await expect(cpuOption).toBeEnabled();
  await expect(cpuOption).toHaveCSS('font-weight', '700');
  await expect(cpuOption).not.toHaveText(/Inkompatibel/);
  await expect(explanation).toBeHidden();
  await choose(page, 'Processor', amdCpu.id);
  await expect(boardOption).toBeDisabled();
  await choose(page, 'Processor', catalog.cpu.find(part => part.socket === 'LGA1851').id);
  await expect(boardOption).toBeEnabled();
});

test('BR-07/10/11: complete builds with unknown storage support can be confirmed with a warning', async ({ page, serve }) => {
  const origin = await serve();
  const catalog = await (await page.request.get(origin + '/api/catalog')).json();
  await page.goto(origin);
  await expect(page.getByText('126 komponenter')).toBeVisible();
  const board = catalog.motherboard.find(part => part.id === 'mb-b850-edge');
  await choose(page, 'Moderkort', board.id);
  const sata = catalog.storage.find(part => part.id === 'samsung-870-evo-2tb');
  await expect(page.getByLabel('Lagring', { exact: true }).locator('option[value="' + sata.id + '"]')).toBeEnabled();
  await choose(page, 'Lagring', sata.id);
  await expect(page.getByText(/anslutningar och gränssnittsstöd behöver verifieras/)).toBeVisible();
  const finish = page.getByRole('button', { name: 'Lägg i varukorg' });
  await expect(finish).toBeDisabled();

  await choose(page, 'Processor', catalog.cpu.find(part => part.socket === board.socket).id);
  await choose(page, 'Grafikkort', catalog.gpu.reduce((shortest, part) => part.length_mm < shortest.length_mm ? part : shortest).id);
  await choose(page, 'Minne', catalog.ram[0].id);
  await choose(page, 'Nätaggregat', catalog.psu.reduce((strongest, part) => part.wattage_w > strongest.wattage_w ? part : strongest).id);
  await choose(page, 'Chassi', catalog.case.find(part => part.supports_form_factors.includes('ATX') && part.max_gpu_length_mm > 358).id);
  await expect(page.locator('#progress')).toHaveText('7 av 7 kategorier valda');
  await expect(page.locator('#build-status')).toHaveText('Bygget kan inte verifieras');
  await expect(page.locator('#finish-help')).toContainText('Kontrollera uppgifterna före köp');
  await expect(finish).toBeEnabled();
  await finish.click();
  await expect(page.locator('#confirmation')).toHaveText('Bygget lades i varukorgen med ej verifierad kompatibilitet.');

  const reload = page.getByRole('button', { name: 'Hämta katalogen igen' });
  await page.route('**/api/catalog', route => route.fulfill({ status: 503 }), { times: 1 });
  await reload.click();
  await expect(page.getByText(/Katalogen kunde inte hämtas/)).toBeVisible();
  await expect(finish).toBeDisabled();

  board.storage_connections = [];
  await page.route('**/api/catalog', route => route.fulfill({ json: catalog }));
  await reload.click();
  await expect(page.locator('#build-status')).toHaveText('Inkompatibelt bygge');
  await expect(finish).toBeDisabled();
  await expect(page.locator('#confirmation')).toBeEmpty();
});

test('FR-10/11: configure several drives and fill all RAM slots with identical kits', async ({ page, serve }) => {
  const origin = await serve();
  const catalog = await (await page.request.get(origin + '/api/catalog')).json();
  await page.goto(origin);
  await expect(page.getByText('126 komponenter')).toBeVisible();
  await choose(page, 'Moderkort', 'mb-asrock-b860-pro-rs');
  await choose(page, 'Minne', 'ram-ddr5-32gb-6000');
  const addKit = page.getByRole('button', { name: 'Lägg till ett minneskit' });
  await addKit.click();
  await expect(page.getByText('4 av 4 minnesplatser används. Totalt 64 GB.')).toBeVisible();
  await expect(addKit).toBeDisabled();
  await page.getByRole('button', { name: 'Ta bort ett minneskit' }).click();
  await expect(addKit).toBeEnabled();
  await addKit.click();

  const addDrive = page.getByRole('button', { name: 'Lägg till lagringsenhet' });
  const sata = 'samsung-870-evo-2tb';
  await choose(page, 'Lagring', sata);
  for (const number of [2, 3, 4]) {
    await addDrive.click();
    await choose(page, 'Lagringsenhet ' + number, sata);
  }
  await addDrive.click();
  const fifth = page.getByLabel('Lagringsenhet 5', { exact: true });
  await expect(fifth.locator('option[value="' + sata + '"]')).toBeDisabled();
  await choose(page, 'Lagringsenhet 5', 'ssd-sn850x-2tb');
  await expect(page.locator('#build').getByText(/Samsung 870 EVO 2TB/)).toHaveCount(4);
  await expect(page.locator('#build').getByText(/WD Black SN850X 2TB/)).toBeVisible();
  await page.getByRole('button', { name: 'Ta bort lagringsenhet 4' }).click();
  await expect(fifth.locator('option[value="' + sata + '"]')).toBeEnabled();
  await expect(page.locator('#build').getByText(/Samsung 870 EVO 2TB/)).toHaveCount(3);

  await choose(page, 'Processor', catalog.cpu.find(part => /Core Ultra 5 225/.test(part.model)).id);
  await choose(page, 'Grafikkort', catalog.gpu.reduce((shortest, part) => part.length_mm < shortest.length_mm ? part : shortest).id);
  await choose(page, 'Nätaggregat', catalog.psu.reduce((strongest, part) => part.wattage_w > strongest.wattage_w ? part : strongest).id);
  await choose(page, 'Chassi', catalog.case.find(part => part.supports_form_factors.includes('ATX') && part.max_gpu_length_mm > 358).id);
  const finish = page.getByRole('button', { name: 'Lägg i varukorg' });
  await expect(page.locator('#build-status')).toHaveText('Komplett kompatibelt bygge');
  await expect(finish).toBeEnabled();
  catalog.storage = catalog.storage.filter(part => part.id !== 'ssd-sn850x-2tb');
  await page.route('**/api/catalog', route => route.fulfill({ json: catalog }));
  await page.getByRole('button', { name: 'Hämta katalogen igen' }).click();
  await expect(page.locator('#issues')).toContainText('Valet finns inte längre i katalogen: Lagringsenhet 5');
  await expect(finish).toBeDisabled();
  await page.getByRole('button', { name: 'Ta bort lagringsenhet 5' }).click();
  await expect(finish).toBeEnabled();
});

test('FR-08/NFR-04: live API supports empty catalogs, retry, updated products and removed IDs', async ({ page, serve }) => {
  const seedOrigin = await serve();
  const catalog = await (await page.request.get(seedOrigin + '/api/catalog')).json();
  const directory = await mkdtemp(join(tmpdir(), 'kretsverket-browser-'));
  try {
    await exerciseLiveUpdates(page, serve, join(directory, 'catalog.json'), catalog);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('menu opens separate views and preserves the build when navigating back', async ({ page, serve }) => {
  const origin = await serve();
  await page.goto(origin);
  const menu = page.getByRole('navigation', { name: 'Huvudmeny' });
  await expect(menu.getByRole('link', { name: 'Bygg dator' })).toHaveAttribute('aria-current', 'page');
  await page.getByText('126 komponenter').waitFor();
  await expect(page.getByRole('region', { name: 'Plattform' }).getByLabel('Moderkort', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Grafik och lagring' }).getByLabel('Lagring', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ström och chassi' }).getByLabel('Nätaggregat', { exact: true })).toBeVisible();
  await choose(page, 'Processor', 'cpu-intel-core-ultra-5-225f');
  await menu.getByRole('link', { name: 'Varukorg' }).click();
  await expect(page.getByRole('heading', { name: 'Varukorg', exact: true })).toBeFocused();
  await expect(page.locator('#bygg')).toBeHidden();
  await expect(menu.getByRole('link', { name: 'Varukorg' })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByLabel('Processor', { exact: true })).toHaveValue('cpu-intel-core-ultra-5-225f');
  await page.goto(origin + '/#leverans');
  await expect(page.getByRole('heading', { name: 'Leverans på julafton' })).toBeVisible();
  await expect(page.locator('#bygg')).toBeHidden();
  await expect(menu.getByRole('link', { name: 'Leverans', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('cart, returning customer and Christmas Eve booking through the browser', async ({ page, serve }) => {
  const origin = await serve({
    delivery: { date: '2026-12-24', slots: [{ start: '10:00', end: '12:00', capacity: 1 }] },
    now: () => Date.parse('2026-12-10T12:00:00Z'),
  });
  await page.goto(origin);
  await expect(page.getByText('126 komponenter')).toBeVisible();
  for (const [category, id] of Object.entries({
    Processor: 'cpu-intel-core-ultra-5-225f', Grafikkort: 'gpu-nvidia-asus-dual-rtx5050-8g',
    Moderkort: 'mb-asrock-b860-pro-rs', Minne: 'ram-ddr5-32gb-6000', Lagring: 'ssd-sn850x-2tb',
    Nätaggregat: 'psu-asrock-pg-1600g', Chassi: 'case-h7-flow',
  })) await choose(page, category, id);
  await page.getByRole('button', { name: 'Lägg i varukorg' }).click();
  await expect(page.getByText('Bygget lades i varukorgen.')).toBeVisible();
  await page.getByRole('link', { name: 'Visa varukorgen' }).click();
  await page.getByRole('button', { name: 'Ändra bygge 1' }).click();
  await page.getByRole('button', { name: 'Lägg till ett minneskit' }).click();
  await page.getByRole('button', { name: 'Spara ändringar' }).click();
  await expect(page.locator('#cart-items > li')).toHaveCount(1);
  await expect(page.locator('#cart-items')).toContainText('2 × G.Skill');
  await page.getByRole('link', { name: 'Fortsätt till leverans' }).click();
  await page.getByRole('link', { name: 'Logga in eller skapa konto' }).click();
  await page.getByLabel('E-postadress', { exact: true }).fill('test@example.test');
  await page.getByLabel('Lösenord', { exact: true }).fill('Testfras med flera ord');
  await page.getByRole('button', { name: 'Skapa konto' }).click();
  await expect(page.getByText('Inloggad som test@example.test')).toBeVisible();
  await page.getByRole('link', { name: 'Hantera leveransadress' }).click();
  await page.getByLabel('Mottagarens namn').fill('Test Kund');
  await page.getByLabel('Gatuadress').fill('Testgatan 1');
  await page.getByLabel('Postnummer').fill('12345');
  await page.getByLabel('Ort', { exact: true }).fill('Teststad');
  await page.getByRole('button', { name: 'Spara adress på kontot' }).click();
  await expect(page.getByText('Adressen sparades.')).toBeVisible();
  const menu = page.getByRole('navigation', { name: 'Huvudmeny' });
  await menu.getByRole('link', { name: 'Konto' }).click();
  await page.getByRole('button', { name: 'Logga ut' }).click();
  await page.getByLabel('E-postadress', { exact: true }).fill('test@example.test');
  await page.getByLabel('Lösenord', { exact: true }).fill('Testfras med flera ord');
  await page.getByRole('button', { name: 'Logga in' }).click();
  await expect(page.getByText('Inloggad som test@example.test')).toBeVisible();
  await menu.getByRole('link', { name: 'Leverans', exact: true }).click();
  await expect(page.getByLabel('Gatuadress')).toHaveValue('Testgatan 1');
  await expect(page.locator('#delivery-date')).toHaveText('24 december 2026 · Svensk tid');
  await page.getByLabel('Leveranstid').selectOption('10:00');
  await page.getByRole('button', { name: 'Granska bokning' }).click();
  await expect(page.locator('#review-summary')).toContainText('24 december 2026');
  await expect(page.locator('#review-summary')).toContainText('Testgatan 1');
  await page.getByRole('button', { name: 'Bekräfta leveransbokning' }).click();
  await expect(page.getByText(/Leveransbokning sparad. Bokningsnummer/)).toBeVisible();
  await auditAccessibility(page);
  await menu.getByRole('link', { name: 'Varukorg' }).click();
  await expect(page.getByText('Varukorgen är tom.')).toBeVisible();
});

async function exerciseLiveUpdates(page, serve, catalogPath, catalog) {
  const origin = await serve({ catalogPath });
  const update = payload => writeFile(catalogPath, JSON.stringify(payload));
  await page.goto(origin);
  await expect(page.getByText(/Katalogen kunde inte hämtas/)).toBeVisible();
  await update(Object.fromEntries(keys.map(key => [key, []])));
  const reload = page.getByRole('button', { name: 'Hämta katalogen igen' });
  await reload.click();
  await expect(page.getByText('Inga delar.', { exact: true })).toBeVisible();
  const added = { ...catalog.cpu[0], id: 'api-new', model: 'Ny API-processor' };
  catalog.cpu.push(added);
  await update(catalog);
  await reload.click();
  await expect(page.getByText('127 komponenter')).toBeVisible();
  await choose(page, 'Processor', added.id);
  const board = catalog.motherboard.find(part => part.socket === added.socket);
  await choose(page, 'Moderkort', board.id);
  await expect(page.locator('#build').getByText(/Ny API-processor/)).toBeVisible();
  await expect(page.locator('#issues')).not.toContainText(/olika socklar/);
  await update({ invalid: true });
  await reload.click();
  await expect(page.getByText(/Katalogen kunde inte hämtas/)).toBeVisible();
  await expect(page.getByLabel('Processor', { exact: true })).toHaveValue(added.id);
  added.model = 'Uppdaterad API-processor';
  added.socket = 'LGA1851';
  await update(catalog);
  await reload.click();
  await expect(page.locator('#build').getByText(/Uppdaterad API-processor/)).toBeVisible();
  await expect(page.locator('#issues').getByText(/olika socklar/)).toBeVisible();
  await expect(page.getByLabel('Processor', { exact: true })).toHaveValue(added.id);
  const ram = catalog.ram.find(part => part.ram_type === board.ram_type);
  await expect(page.getByLabel('Minne', { exact: true }).locator('option[value="' + ram.id + '"]')).toBeEnabled();
  await choose(page, 'Processor', catalog.cpu[0].id);
  await expect(page.locator('#issues')).not.toContainText(/olika socklar/);
  added.socket = catalog.cpu[0].socket;
  await update(catalog);
  await reload.click();
  await expect(page.getByLabel('Processor', { exact: true }).locator('option[value="' + added.id + '"]')).toBeEnabled();
  await choose(page, 'Processor', added.id);
  catalog.cpu.pop();
  await update(catalog);
  await reload.click();
  await expect(page.getByText(/Valet finns inte längre/)).toBeVisible();
}

test('NFR-01/05: keyboard entry, no horizontal overflow and automated accessibility checks', async ({ page, serve }) => {
  await page.goto(await serve());
  await expect(page.getByText('126 komponenter')).toBeVisible();
  await expect(page.locator('.workshop-image')).toHaveJSProperty('complete', true);
  expect(await page.locator('.workshop-image').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Hoppa till innehållet' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Hämta katalogen igen' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Processor' })).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#progress')).toHaveText('1 av 7 kategorier valda');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  await auditAccessibility(page);
});

test('WCAG 1.4.4: headings and intro follow text enlargement across layout widths', async ({ page, serve }) => {
  await page.goto(await serve());
  await expect(page.getByText('126 komponenter')).toBeVisible();
  const textSizes = () => page.locator('h1, #catalog-heading, .hero-copy > p:nth-child(3)')
    .evaluateAll(items => items.map(item => parseFloat(getComputedStyle(item).fontSize)));
  const baseline = await textSizes();
  await page.setViewportSize({ width: 640, height: 900 });
  expect(await textSizes()).toEqual(baseline);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  expect(await textSizes()).toEqual(baseline.map(size => size * 2));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
});

async function auditAccessibility(page) {
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(audit.violations).toEqual([]);
}

test('Christmas welcome can be played and paused when autoplay is blocked', async ({ page, serve }) => {
  await page.addInitScript(() => {
    const nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!navigator.userActivation.hasBeenActive) {
        return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
      }
      return nativePlay.call(this);
    };
  });
  await page.goto(await serve());
  const play = page.getByRole('button', { name: 'Spela Jingle Bells' });
  await expect(play).toBeVisible();
  await play.click();
  const pause = page.getByRole('button', { name: 'Pausa Jingle Bells' });
  await expect(pause).toBeVisible();
  await expect.poll(() => page.locator('#welcome-audio').evaluate(audio => audio.currentTime)).toBeGreaterThan(0);
  await expect.poll(() => page.locator('#welcome-audio').evaluate(audio => audio.duration)).toBeGreaterThan(3);
  await pause.click();
  await expect(play).toBeVisible();
  await expect(page.locator('#welcome-audio')).toHaveJSProperty('paused', true);
});

test('Christmas welcome autoplays only on the first visit in a tab when permitted', async ({ serve }, info) => {
  const browser = await chromium.launch({
    executablePath: info.project.use.launchOptions?.executablePath,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const { viewport, isMobile, hasTouch } = info.project.use;
    const page = await browser.newPage({ viewport, isMobile, hasTouch });
    await page.goto(await serve());
    const audio = page.locator('#welcome-audio');
    await expect(page.getByRole('button', { name: 'Pausa Jingle Bells' })).toBeVisible();
    const duration = await audio.evaluate(media => media.duration);
    expect(duration).toBeGreaterThan(0);
    expect(duration).toBeLessThanOrEqual(3);
    await expect(audio).toHaveJSProperty('ended', true);
    await page.reload();
    await expect(audio).toHaveJSProperty('paused', true);
    await expect(page.getByRole('button', { name: 'Spela Jingle Bells' })).toBeVisible();
  } finally {
    await browser.close();
  }
});
