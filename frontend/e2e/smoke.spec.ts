import { expect, test, type Page } from '@playwright/test';
import { startStubAgent, type StubAgent } from './stub-agent';

const LIVE_PORT = 8799;
const UNAUTHORIZED_PORT = 8798;

let live: StubAgent;
let unauthorized: StubAgent;

test.beforeAll(async () => {
  live = await startStubAgent(LIVE_PORT, 'live');
  unauthorized = await startStubAgent(UNAUTHORIZED_PORT, 'unauthorized');
});

test.afterAll(async () => {
  await live?.close();
  await unauthorized?.close();
});

async function seedConnection(page: Page, baseUrl: string, token: string): Promise<void> {
  await page.addInitScript(
    ({ url, accessToken }) => {
      localStorage.setItem(
        'zor.ui.v1',
        JSON.stringify({ state: { baseUrl: url, token: accessToken }, version: 0 }),
      );
    },
    { url: baseUrl, accessToken: token },
  );
}

test('auth-required state explains what to do', async ({ page }) => {
  await seedConnection(page, `http://127.0.0.1:${UNAUTHORIZED_PORT}`, 'rejected-token');
  await page.goto('/#/');

  await expect(page.locator('header').first()).toContainText('Unauthorized', { timeout: 15000 });
  await expect(page.getByText('Authentication required').first()).toBeVisible();
  await expect(page.getByText('Sign in from Settings', { exact: false }).first()).toBeVisible();
});

test('live screens render agent telemetry', async ({ page }) => {
  await seedConnection(page, `http://127.0.0.1:${LIVE_PORT}`, 'stub-token');
  await page.goto('/#/');

  await expect(page.locator('header').first()).toContainText('Live', { timeout: 15000 });
  await expect(page.getByText('uday').first()).toBeVisible();
  await expect(page.getByText('AMD Ryzen 7 7435HS').first()).toBeVisible();

  await page.evaluate(() => {
    location.hash = '#/processor';
  });
  await expect(page.locator('main').getByRole('heading', { name: 'Processor' })).toBeVisible();
  await expect(page.getByText('16 cores').first()).toBeVisible();
});
