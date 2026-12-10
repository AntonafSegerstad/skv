// WCAG 2.2 A/AA-granskning (KR-053–KR-065) av alla vyer och viktiga tillstånd. Körs på dator och mobil.
// axe täcker det som går att avgöra automatiskt; övriga kontroller nedan mäter kriterier som axe inte täcker.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { ACCEPTANCE_STORE } from '../../playwright.config.js';

const SEED = new URL('../../data/Katalog.txt', import.meta.url);
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const OK_BUILD = { cpu: 'cpu-r5-9600x', motherboard: 'mb-b850-edge', ram: ['ram-ddr5-32gb-6000'], storage: ['ssd-sn850x-2tb'], gpu: 'gpu-rtx-5060-ti-16gb', psu: 'psu-1000w-plat', case: 'case-h7-flow' };
const email = () => `wcag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@exempel.se`;

async function axe(page, label) {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(r.violations.map((v) => `${label} – ${v.id} (${v.impact}): ${v.help} [${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}]`)).toEqual([]);
}

/** 1.4.10: inget horisontellt rullande vid 320 CSS-px (motsvarar 400 % zoom på 1280 px). */
async function reflow(page, label) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.setViewportSize(size);
  expect(overflow, `${label}: horisontell rullning vid 320 px`).toBeLessThanOrEqual(0);
}

/** 1.4.12: textavstånd enligt kriteriet får inte klippa text eller ge horisontell rullning. */
async function textSpacing(page, label) {
  const style = await page.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }' });
  const problems = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, a, label, h1, h2, h3, p, dt, dd, li, summary, legend')) {
      if (!el.offsetParent) continue;
      const cs = getComputedStyle(el);
      const clips = (v) => v === 'hidden' || v === 'clip';
      if ((clips(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) || (clips(cs.overflowY) && el.scrollHeight > el.clientHeight + 1)) {
        if (!el.closest('.visually-hidden')) out.push(`${el.tagName.toLowerCase()}: "${el.textContent.trim().slice(0, 40)}"`);
      }
    }
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('horisontell rullning');
    return out;
  });
  await style.evaluate((n) => n.remove());
  expect(problems, `${label}: text klipps med ökat textavstånd`).toEqual([]);
}

/** 2.5.8: interaktiva mål minst 24×24 CSS-px (länkar i löptext undantas enligt kriteriet). */
async function targetSize(page, label) {
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), summary, select, textarea')) {
      if (!el.offsetParent || el.closest('.visually-hidden')) continue;
      if (el.tagName === 'A' && el.closest('p, li, dd') && !el.classList.contains('btn')) continue; // länk i text: undantag
      const target = el.type === 'radio' ? el.closest('label') ?? el : el;
      const r = target.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) out.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.name || el.id).trim().slice(0, 30)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, `${label}: för små klickytor`).toEqual([]);
}

/** 2.4.7/2.4.11: varje element som får fokus med Tab har synlig markering och döljs inte helt. */
async function focusVisible(page, label, tabs = 40) {
  // Webbläsarens egen rullning till fokus mäts (respekterar scroll-padding). Utan mjuk rullning hinner läget sätta sig.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => {});
  await page.evaluate(() => document.activeElement?.blur());
  const problems = [];
  for (let i = 0; i < tabs; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const marked = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
      const r = el.getBoundingClientRect();
      const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 2, r.top + 2], [r.right - 2, r.bottom - 2]];
      const visible = pts.some(([x, y]) => { const hit = document.elementFromPoint(x, y); return hit && (hit === el || el.contains(hit) || hit.contains(el) || hit.closest('label')?.contains(el)); });
      return { name: `${el.tagName.toLowerCase()}#${el.id || ''} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`, marked, visible };
    });
    if (!info) continue;
    if (!info.marked) problems.push(`ingen fokusmarkering: ${info.name}`);
    if (!info.visible) problems.push(`fokus dolt: ${info.name}`);
  }
  await page.emulateMedia({ reducedMotion: null });
  expect(problems, `${label}: fokus`).toEqual([]);
}

async function all(page, label, { focus = true } = {}) {
  await axe(page, label);
  await reflow(page, label);
  await textSpacing(page, label);
  await targetSize(page, label);
  if (focus) await focusVisible(page, label);
}

async function register(page) {
  const r = await page.request.post('/api/account/register', { data: { name: 'Wcag Testsson', email: email(), password: 'julklapp2026!', street: 'Tomtegatan 1', postalCode: '12345', city: 'Mora' } });
  expect(r.status()).toBe(201);
}
async function putInCart(page, preset = 'Gaming – 1440p') {
  await page.goto('/');
  await page.locator('.preset-card', { hasText: preset }).getByRole('button', { name: /^Lägg i varukorg/ }).click();
  await expect(page.locator('#cart-count')).not.toHaveText('0');
}

// 1.4.12 testas med injicerad stilmall, som en användares egen stilmall/tillägg. Sådana omfattas inte av sidans CSP,
// därför kringgås CSP i den här sviten. CSP:n i sig testas i tests/api/security.test.js.
test.use({ bypassCSP: true });

test.beforeEach(async ({ page }) => {
  writeFileSync(ACCEPTANCE_STORE, readFileSync(SEED));
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/');
  await expect(page.locator('.preset-card').first()).toBeVisible();
});

test('3.1.1/2.4.2/2.4.1/4.1.3: språk, sidtitlar per vy, hoppa-länkar och statusområde', async ({ page }) => {
  await expect(page.locator('html')).toHaveAttribute('lang', 'sv');
  await expect(page).toHaveTitle(/Bygg din dator – Kretsverket/);
  await expect(page.locator('.skip-link')).toHaveCount(2);
  await expect(page.locator('#live')).toHaveAttribute('aria-live', 'polite');
  await page.goto('/#konto');
  await expect(page).toHaveTitle('Mitt konto – Kretsverket');
  await page.goto('/#kassa');
  await expect(page).toHaveTitle('Kassa – Kretsverket');
  for (const hash of ['/', '/#konto', '/#kassa']) {
    await page.goto(hash);
    await expect(page.locator('h1:visible')).toHaveCount(1);
  }
});

test('Byggverktyget: färdiga byggen, produktlista med spärrade delar och bygge med konflikt', async ({ page }) => {
  await all(page, 'Färdiga byggen');
  await page.evaluate((s) => { sessionStorage.setItem('krets.selection', JSON.stringify(s)); sessionStorage.setItem('krets.category', '"motherboard"'); }, { cpu: 'cpu-r5-9600x', ram: ['ram-ddr5-32gb-6000', 'ram-ddr5-32gb-6000'] });
  await page.reload();
  await expect(page.locator('.list-divider')).toBeVisible();
  await all(page, 'Moderkort med spärrade delar');
  await page.evaluate((s) => sessionStorage.setItem('krets.selection', JSON.stringify(s)), { ...OK_BUILD, motherboard: 'mb-z890-tomahawk' });
  await page.reload();
  await expect(page.locator('#build-status')).toContainText('Konflikt');
  await all(page, 'Bygge med konflikt');
  await page.evaluate((s) => sessionStorage.setItem('krets.selection', JSON.stringify(s)), OK_BUILD);
  await page.reload();
  await expect(page.locator('#build-status')).toContainText('Klart!');
  await all(page, 'Komplett bygge');
});

test('Varukorgsdialogen', async ({ page }) => {
  await putInCart(page);
  await page.locator('#cart-button').click();
  await expect(page.getByRole('dialog', { name: 'Varukorg' })).toBeVisible();
  await axe(page, 'Varukorg');
  await targetSize(page, 'Varukorg');
  // Fokus stannar i dialogen och Escape stänger (2.1.2 ingen tangentbordsfälla)
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    // Fokus får aldrig hamna på sidans innehåll bakom dialogen (webbläsarens egna kontroller räknas inte)
    expect(await page.evaluate(() => { const a = document.activeElement; return !a || a === document.body || Boolean(a.closest('dialog')); })).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Varukorg' })).toBeHidden();
});

test('Kassan som gäst: tom, med fel och ifylld', async ({ page }) => {
  await putInCart(page);
  await page.goto('/#kassa');
  await expect(page.getByRole('heading', { name: 'Kontaktuppgifter' })).toBeVisible();
  await all(page, 'Kassa gäst');
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.locator('#checkout-summary')).toBeFocused();
  await all(page, 'Kassa med fel', { focus: false });
});

test('Kassan inloggad och orderbekräftelsen', async ({ page }) => {
  await register(page);
  await putInCart(page, 'Kontor & studier');
  await page.goto('/#kassa');
  await page.reload();
  await expect(page.locator('.slot-option').first()).toBeVisible();
  await all(page, 'Kassa inloggad');
  await page.locator('.slot-option:not(.is-full)').first().click();
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.getByRole('heading', { name: /Tack för din beställning/ })).toBeVisible();
  await all(page, 'Orderbekräftelse');
});

test('Mitt konto: utloggad, med fel, inloggad med köp och faktura, uppföljning', async ({ page }) => {
  await page.goto('/#konto');
  await expect(page.getByRole('heading', { name: 'Följ en beställning' })).toBeVisible();
  await all(page, 'Konto utloggad');
  await page.getByRole('button', { name: 'Skapa konto' }).click();
  await page.getByRole('button', { name: 'Visa beställningen' }).click();
  await all(page, 'Konto med fel', { focus: false });
  await register(page);
  await putInCart(page, 'Kontor & studier');
  await page.goto('/#kassa');
  await page.reload();
  await page.locator('.slot-option:not(.is-full)').first().click();
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.getByRole('heading', { name: /Tack för din beställning/ })).toBeVisible();
  await page.goto('/#konto');
  await expect(page.locator('.order')).toHaveCount(1);
  await page.locator('.order .invoice-details summary').click();
  await all(page, 'Konto inloggad med köp');
});
