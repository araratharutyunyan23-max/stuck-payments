// The page for people who read Russian, hold a phone, use no mouse, or are faster than the printer.

import type { Page } from '@playwright/test';
import {
  expect,
  expectNoSidewaysScroll,
  investigate,
  openTicket,
  receipt,
  savedTicket,
  step,
  test,
  ticketButton,
  ticketTitle,
  timeline,
} from './demo.ts';

test.describe('in Russian', () => {
  test.use({ locale: 'ru-RU' });

  test('a Russian browser gets the Russian page and a Russian investigation', async ({ page }) => {
    await openTicket(page, 'T-101');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Клиент заплатил, а доступа нет.');

    await investigate(page);
    await expect(step(page, 'Спрашивает DemoPay')).toBeVisible();
    await expect(
      receipt(page).getByRole('heading', { name: 'Оплачено, но уведомление потерялось у нас' }),
    ).toBeVisible();
    await expect(timeline(page).getByText('p_1101: оплачен, 49.00 USD')).toBeVisible();
    await receipt(page).getByRole('button', { name: 'Подтвердить' }).click();
    await expect(receipt(page).getByText('Подтвердил человек')).toBeVisible();
    await expect(ticketButton(page, 'Maria Keller')).toContainText('исправлено');
  });

  test("a question about somebody else's payment gets no answer", async ({ page }) => {
    await openTicket(page, 'T-113');
    await investigate(page);
    await expect(receipt(page).getByText('Осторожно')).toBeVisible();
    await expect(timeline(page).getByText('p_1101')).toHaveCount(0);
    await expect(receipt(page).getByRole('button', { name: 'Подтвердить' })).toHaveCount(0);
  });
});

test('the language can be changed at any moment and is remembered', async ({ page }) => {
  await openTicket(page, 'T-101');
  await investigate(page);
  await page.getByRole('button', { name: 'Русский' }).click();
  await expect(receipt(page).getByText('Предлагаемое исправление')).toBeVisible();
  // What the model wrote stays in the language of the run, and the page says so.
  await expect(receipt(page).getByText('поэтому этот текст на английском')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Клиент заплатил, а доступа нет.');
});

for (const [width, height] of [
  [390, 844],
  [360, 640],
]) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width: width ?? 0, height: height ?? 0 }, hasTouch: true });

    test('nothing sticks out sideways at any step', async ({ page }) => {
      await openTicket(page, 'T-101');
      await expectNoSidewaysScroll(page);

      await page.getByRole('button', { name: 'Another ticket' }).tap();
      await expect(ticketButton(page, 'Victor Hale')).toContainText('T-112');
      await expectNoSidewaysScroll(page);
      await page.getByRole('button', { name: 'Close the list' }).tap();

      await investigate(page);
      await expectNoSidewaysScroll(page);
      await receipt(page).getByRole('button', { name: 'Confirm' }).tap();
      await expect(receipt(page).getByText('Confirmed by a person')).toBeInViewport();
      await expectNoSidewaysScroll(page);
    });

    test('Investigate is on the first screen, and an opened ticket starts at its title', async ({ page }) => {
      await openTicket(page, 'T-101');
      await expect(page.getByRole('button', { name: 'Investigate' })).toBeInViewport({ ratio: 1 });

      await investigate(page);
      await receipt(page).getByRole('button', { name: 'Reject' }).tap();
      await receipt(page).getByRole('button', { name: 'Open T-112' }).tap();
      const title = ticketTitle(page, 'Team payment is stuck');
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(title).toBeFocused();
    });

    test('the explanation below does not jump when the ticket arrives', async ({ page }) => {
      await page.route('**/api/tickets/T-101', () => {}); // never answers
      await page.goto('/#T-101');
      await expect(page.getByRole('heading', { name: 'How it works' })).toBeAttached();
      await expect(page.getByRole('heading', { name: 'How it works' })).not.toBeInViewport();
    });
  });
}

/** Presses Tab like a person who does not use a mouse until the button has the focus. */
async function tabTo(page: Page, name: string): Promise<void> {
  const target = page.getByRole('button', { name, exact: true });
  for (let presses = 0; presses < 60; presses++) {
    if (await target.evaluateAll((found) => found.includes(document.activeElement as HTMLElement))) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab does not reach "${name}"`);
}

test('everything can be done with the keyboard', async ({ page }) => {
  await openTicket(page, 'T-101');
  await tabTo(page, 'Investigate');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Go to the fix' })).toBeVisible();
  await tabTo(page, 'Go to the fix');
  await page.keyboard.press('Enter');
  await tabTo(page, 'Confirm');
  await expect(page.getByRole('button', { name: 'Confirm' })).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(receipt(page).getByText('Confirmed by a person')).toBeVisible();
  // The button is gone, so the focus has to be on the result and not at the top of the page.
  await expect(receipt(page).locator(':focus')).toContainText('The fix is applied');
});

test('the first Tab offers a way past the list of tickets', async ({ page }) => {
  await openTicket(page, 'T-101');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(ticketTitle(page, 'Paid for Team, still on Free')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Investigate' })).toBeFocused();
});

test('a button that is working stays readable under the mouse', async ({ page }) => {
  await openTicket(page, 'T-101');
  await investigate(page);
  await page.route('**/api/proposals/*/confirm', () => {}); // never answers
  const confirm = receipt(page).getByRole('button', { name: 'Confirm' });
  await confirm.click();
  await expect(confirm).toHaveAttribute('aria-disabled', 'true');
  const working = await confirm.evaluate((button) => getComputedStyle(button).backgroundColor);
  await page.mouse.move(0, 0);
  await expect(confirm).toHaveCSS('background-color', working);
});

test.describe('with animation', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('the receipt is printed step by step, and the rest can be shown at once', async ({ page }) => {
    await openTicket(page, 'T-101');
    await receipt(page).getByRole('button', { name: 'Investigate' }).click();
    await expect(receipt(page).getByText(/^2\. /)).toBeVisible();
    await expect(receipt(page).getByText(/^7\. /)).toHaveCount(0);
    await expect(ticketButton(page, 'Maria Keller')).toContainText('15:06');

    await receipt(page).getByRole('button', { name: 'Skip animation' }).click();
    await expect(receipt(page).getByRole('button', { name: 'Confirm' })).toBeVisible();
    await expect(ticketButton(page, 'Maria Keller')).toContainText('investigated');
  });
});

test.describe('when the server has forgotten the run', () => {
  test.use({ expectedErrors: /status of 404/ });

  test('the page says so, and the ticket can be investigated again', async ({ page }) => {
    await openTicket(page, 'T-101');
    await page.route('**/api/runs/*/events', (route) => route.fulfill({ status: 404 }), { times: 1 });
    await page.getByRole('button', { name: 'Investigate' }).click();
    await expect(receipt(page).getByText('The connection to this investigation is lost.')).toBeVisible();
    // The run itself goes on, and the server allows one at a time.
    await expect.poll(async () => (await savedTicket(page, 'T-101')).state).toBe('investigated');
    await receipt(page).getByRole('button', { name: 'Investigate again' }).click();
    await expect(receipt(page).getByRole('button', { name: 'Confirm' })).toBeVisible();
  });
});

test.describe('without a recording', () => {
  // The browser itself writes every answer with an error status into the console.
  test.use({ expectedErrors: /status of 503/, viewport: { width: 360, height: 640 } });

  test('a ticket says that it has none and names the ones that do', async ({ page }) => {
    // Answered here and not by the server: the test has to work when every ticket is recorded.
    const message = { en: 'This ticket has no recording.', ru: 'Записи нет.' };
    await page.route('**/api/tickets/T-102/runs', (route) =>
      route.fulfill({ status: 503, json: { error: { code: 'no_recording', message } } }),
    );
    await openTicket(page, 'T-102');
    await page.getByRole('button', { name: 'Investigate' }).click();
    // On a phone the receipt begins below the button.
    await expect(receipt(page).getByRole('status').filter({ hasText: message.en })).toBeInViewport();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
