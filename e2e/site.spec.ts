import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';

const test = base.extend<{ clean: undefined }>({
  clean: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1:4208/') && !r.url().startsWith('data:')) problems.push(r.url()); });
    await use(undefined);
    expect(problems).toEqual([]);
  }, { auto: true }],
});

const number = (text: string) => Number(text.replace(/[^\d]/g, ''));
const total = async (page: Page, side: 'under' | 'over') => number(await page.getByTestId(`total-${side}`).locator('strong').innerText());
const ids = (page: Page) => page.getByTestId('finding').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')!));

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('finding')).toHaveCount(15);
});

test('says the data is invented and never says owed', async ({ page }) => {
  await expect(page.getByText('Invented demo data.', { exact: false }).first()).toBeVisible();
  const text = (await page.locator('body').innerText()).toLowerCase();
  expect(text).toContain('possibly unbilled');
  expect(text).not.toMatch(/recovered|guaranteed|you are owed/);
});

test('each total opens the findings behind it', async ({ page }) => {
  for (const side of ['under', 'over'] as const) {
    await page.getByTestId(`total-${side}`).click();
    const shown = await page.getByTestId('finding').locator('.num').allInnerTexts();
    expect(shown.map(number).reduce((a, b) => a + b, 0)).toBe(await total(page, side));
  }
});

test('from every finding, every step opens its source in one click', async ({ page }) => {
  for (const id of await ids(page)) {
    const finding = page.locator(`[data-id="${id}"]`);
    await finding.click();
    // The finding view renders with this state, so the steps counted next belong to it.
    await expect(finding).toHaveAttribute('aria-pressed', 'true');
    const steps = page.getByTestId('step');
    const count = await steps.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const button = steps.nth(i);
      await button.click();
      const pane = page.getByTestId('source');
      const label = await button.locator('span').first().innerText();
      await expect(pane.getByRole('heading')).toHaveText(`Source: ${label}`);
      const wanted = await button.getAttribute('data-rows');
      const shown = await pane.locator('[data-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')!));
      expect(shown.sort().join(' ')).toBe(wanted);
      const facts = Number(await button.getAttribute('data-facts'));
      if (facts > 0) await expect(pane.locator('[data-testid="document"] mark').first()).toBeVisible();
      else await expect(pane.getByTestId('document')).toHaveCount(0);
      expect(facts > 0 || wanted !== '').toBe(true);
    }
  }
});

test('an approved extra highlights the words that approved it', async ({ page }) => {
  await page.locator('[data-id^="unbilled_extra"]').first().click();
  const job = (await page.getByTestId('step').first().innerText()).match(/X-[A-Z]{3}-\d{2}/)![0];
  await expect(page.getByTestId('source').locator('mark')).toContainText(job);
});

test('after settling a finding, the total opens only what it still counts', async ({ page }) => {
  await page.getByTestId('finding').nth(1).click();
  await page.getByTestId('mark-settled').click();
  await page.getByTestId('total-under').click();
  const shown = await page.getByTestId('finding').locator('.num').allInnerTexts();
  await expect(page.getByTestId('finding')).toHaveCount(11);
  expect(shown.map(number).reduce((a, b) => a + b, 0)).toBe(await total(page, 'under'));
});

test('a broken link does not break the page', async ({ page }) => {
  await page.goto('/#f=%');
  await page.reload();
  await expect(page.getByTestId('finding')).toHaveCount(15);
});

test('a finding can be opened by its link', async ({ page }) => {
  const id = (await ids(page))[3]!;
  await page.goto(`/#f=${encodeURIComponent(id)}`);
  await page.reload();
  await expect(page.locator(`[data-id="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('source')).toBeVisible();
});

for (const [mark, leaves] of [['bill', false], ['settled', true], ['not_billable', true], ['unsure', false]] as const) {
  test(`mark ${mark} ${leaves ? 'leaves' : 'stays in'} the total and survives a reload`, async ({ page }) => {
    await page.getByTestId('total-under').click();
    const before = await total(page, 'under');
    const first = page.getByTestId('finding').first();
    const amount = number(await first.locator('.num').innerText());
    await first.click();
    await page.getByTestId(`mark-${mark}`).click();
    const after = leaves ? before - amount : before;
    expect(await total(page, 'under')).toBe(after);
    expect(number(await page.getByTestId(`subtotal-${mark}-under`).innerText())).toBe(amount);
    await page.reload();
    await expect(page.getByTestId(`subtotal-${mark}-under`)).not.toHaveText('PHP 0.00');
    expect(await total(page, 'under')).toBe(after);
  });
}

test('undo and reset, with the question inside the page', async ({ page }) => {
  const before = await total(page, 'under');
  await page.getByTestId('total-under').click();
  await page.getByTestId('finding').first().click();
  await page.getByTestId('mark-settled').click();
  expect(await total(page, 'under')).toBeLessThan(before);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await total(page, 'under')).toBe(before);
  await page.getByTestId('mark-settled').click();
  await page.getByRole('button', { name: 'Reset marks' }).click();
  expect(await total(page, 'under')).toBeLessThan(before);
  await page.getByRole('button', { name: 'Yes, clear' }).click();
  expect(await total(page, 'under')).toBe(before);
});

test('overbilling offers Correct it, and filters work', async ({ page }) => {
  await page.getByTestId('total-over').click();
  await page.getByTestId('finding').first().click();
  await expect(page.getByTestId('mark-bill')).toHaveText('Correct it');
  await page.getByLabel('Direction').selectOption('');
  await page.getByLabel('Kind').selectOption('wrong_rate');
  await expect(page.getByTestId('finding')).toHaveCount(3);
  await page.getByLabel('Mark', { exact: true }).selectOption('settled');
  await expect(page.getByText('No findings match these filters.')).toBeVisible();
});

test('replay is labeled, and checks are listed', async ({ page }) => {
  await page.getByRole('button', { name: 'How it was read' }).click();
  await expect(page.getByRole('heading', { name: 'Replay of a saved run' })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Client 2 of 5')).toBeVisible();
  await page.getByRole('button', { name: 'Checks' }).click();
  await expect(page.getByRole('heading', { name: 'Facts the code refused' })).toBeVisible();
  await expect(page.getByTestId('holdout')).toContainText('Found 14 of 15 planted leaks, 1 missed, 1 false alarm.');
});

test('works when storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
  });
  await page.reload();
  await expect(page.getByText('marks will not be saved', { exact: false })).toBeVisible();
  await page.getByTestId('finding').first().click();
  await page.getByTestId('mark-settled').click();
  await expect(page.getByTestId('mark-settled')).toHaveAttribute('aria-pressed', 'true');
});

test('works from the keyboard', async ({ page }) => {
  await page.getByTestId('finding').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('source')).toBeVisible();
  await page.getByTestId('step').nth(1).focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('step').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('mark-unsure').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('mark-unsure')).toHaveAttribute('aria-pressed', 'true');
});

test('fits a 360 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByTestId('finding').first().click();
  await expect(page.getByTestId('source')).toBeVisible();
  await expect(page.getByTestId('step').first()).toBeInViewport();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test('axe finds nothing serious', async ({ page }) => {
  await page.getByTestId('finding').first().click();
  for (const view of ['Findings', 'How it was read', 'Checks']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  }
});
