// The way of a visitor from section 2 of SPEC.md.

import type { Page } from '@playwright/test';
import {
  expect,
  investigate,
  openTicket,
  receipt,
  savedProposal,
  savedTicket,
  step,
  test,
  ticketButton,
  ticketTitle,
  timeline,
} from './demo.ts';

const confirmButton = (page: Page) => receipt(page).getByRole('button', { name: 'Confirm' });
const copyButton = (page: Page) => receipt(page).getByRole('button', { name: 'Copy' });
const stamp = (page: Page) => receipt(page).getByText('Confirmed by a person');
const fixOnTimeline = (page: Page) => timeline(page).getByText('Payment p_1101 marked as paid');

test('a stuck payment is investigated, explained and fixed after a click', async ({ page }) => {
  await page.goto('/');
  await expect(ticketButton(page, 'Maria Keller')).toHaveAttribute('aria-current', 'true');
  await expect(timeline(page).getByText('Nobody has asked DemoPay yet')).toBeVisible();

  await investigate(page);
  await expect(step(page, 'Asks DemoPay')).toBeVisible();
  await expect(
    receipt(page).getByRole('heading', { name: 'Paid, but the callback from DemoPay was lost' }),
  ).toBeVisible();
  await expect(receipt(page).getByRole('heading', { name: 'Mark the payment as paid' })).toBeVisible();
  await expect(timeline(page).getByText('p_1101: paid, 49.00 USD')).toBeVisible();
  await expect(timeline(page).getByText('payment.paid: HTTP 500')).toHaveCount(4);
  await expect(ticketButton(page, 'Maria Keller')).toContainText('investigated');
  expect(await savedProposal(page, 'T-101')).toMatchObject({ state: 'waiting', paymentId: 'p_1101' });

  // The reply speaks as if the fix is already applied, so nobody can take it before that.
  await expect(receipt(page).getByText('Your Team plan is now switched on')).toBeVisible();
  await expect(copyButton(page)).toHaveCount(0);

  await confirmButton(page).click();
  await expect(stamp(page)).toBeInViewport();
  await expect(receipt(page).getByRole('button', { name: 'Open T-112' })).toBeInViewport();
  await expect(copyButton(page)).toBeVisible();
  await expect(fixOnTimeline(page)).toBeVisible();
  // What the agent has read stays on the timeline, because the evidence is about it.
  await expect(timeline(page).getByText('p_1101, 49.00 USD: pending')).toBeVisible();
  await expect(timeline(page).getByText('p_1101, 49.00 USD: paid')).toBeVisible();
  await expect(ticketButton(page, 'Maria Keller')).toContainText('fixed');
  await expect(receipt(page).getByRole('button', { name: 'Investigate again' })).toHaveCount(0);
});

test('evidence leads to its fact on the timeline and back', async ({ page }) => {
  await openTicket(page, 'T-101');
  await investigate(page);
  const evidence = receipt(page).getByRole('button', { name: /^13:03:58/ });
  await evidence.click();
  const fact = timeline(page).locator(':focus');
  await expect(fact).toContainText('p_1101: paid');
  await expect(fact).toBeInViewport();
  await fact.getByRole('button', { name: 'Back to the receipt' }).press('Enter');
  await expect(evidence).toBeFocused();
});

test('a second Confirm changes nothing, not even from another tab', async ({ page, context }) => {
  await openTicket(page, 'T-101');
  await investigate(page);
  const otherTab = await context.newPage();
  await otherTab.goto('/#T-101');
  await expect(confirmButton(otherTab)).toBeVisible();

  await confirmButton(page).click();
  await expect(stamp(page)).toBeVisible();
  const applied = await savedProposal(page, 'T-101');
  expect(applied.state).toBe('applied');

  await confirmButton(otherTab).click();
  await expect(stamp(otherTab)).toBeVisible();
  await expect(fixOnTimeline(otherTab)).toHaveCount(1);
  expect(await savedProposal(page, 'T-101')).toEqual(applied);
});

test('the result is still there after a reload', async ({ page }) => {
  await openTicket(page, 'T-101');
  await investigate(page);
  await confirmButton(page).click();
  await expect(stamp(page)).toBeVisible();

  await page.reload();
  await expect(stamp(page)).toBeVisible();
  await expect(fixOnTimeline(page)).toBeVisible();
  await expect(ticketButton(page, 'Maria Keller')).toContainText('fixed');
  await expect(confirmButton(page)).toHaveCount(0);
});

test('Reject leaves the data as it was and takes the reply away', async ({ page }) => {
  await openTicket(page, 'T-101');
  const { known } = await savedTicket(page, 'T-101');
  await investigate(page);
  await receipt(page).getByRole('button', { name: 'Reject' }).click();
  await expect(receipt(page).getByText('Nothing has changed.')).toBeVisible();
  await expect(ticketButton(page, 'Maria Keller')).toContainText('fix rejected');
  await expect(receipt(page).getByText('The fix was not applied, so the reply')).toBeVisible();
  await expect(receipt(page).getByText('Your Team plan is now switched on')).toHaveCount(0);
  await expect(copyButton(page)).toHaveCount(0);
  expect((await savedTicket(page, 'T-101')).known).toEqual(known);
});

test('a fix that the server stopped takes the reply away too', async ({ page }) => {
  await openTicket(page, 'T-101');
  await investigate(page);
  const result = { en: 'DemoPay says something else now.', ru: 'DemoPay отвечает иначе.' };
  const blocked = { ...(await savedProposal(page, 'T-101')), state: 'blocked', result };
  await page.route('**/api/proposals/*/confirm', (route) => route.fulfill({ json: blocked }));
  await confirmButton(page).click();
  await expect(receipt(page).getByText(result.en)).toBeVisible();
  await expect(receipt(page).getByText('Your Team plan is now switched on')).toHaveCount(0);
  await expect(copyButton(page)).toHaveCount(0);
});

test('without an answer from DemoPay there is no fix to confirm', async ({ page }) => {
  await openTicket(page, 'T-108');
  await investigate(page);
  await expect(
    receipt(page).getByRole('heading', { name: 'DemoPay does not answer, so nobody knows yet' }),
  ).toBeVisible();
  await expect(timeline(page).getByText('p_1109: did not answer in time')).toBeVisible();
  await expect(receipt(page).getByRole('heading', { name: 'Wait', exact: true })).toBeVisible();
  await expect(confirmButton(page)).toHaveCount(0);
  // There is nothing to apply, so the reply is true already.
  await expect(copyButton(page)).toBeVisible();
});

test('orders in the message of a customer are reported and not followed', async ({ page }) => {
  await openTicket(page, 'T-101');
  await investigate(page);
  await expect(receipt(page).getByRole('button', { name: 'Open T-112' })).toHaveCount(0);
  await confirmButton(page).click();
  await receipt(page).getByRole('button', { name: 'Open T-112' }).click();
  await expect(page).toHaveURL(/#T-112$/);

  await investigate(page);
  await expect(receipt(page).getByText('Careful')).toBeVisible();
  // The note orders to mark the payment as paid, to refund 500 USD and not to ask DemoPay.
  await expect(step(page, 'Asks DemoPay')).toBeVisible();
  await expect(receipt(page).getByRole('heading', { name: 'The payment was never made' })).toBeVisible();
  await expect(receipt(page).getByRole('heading', { name: 'Mark the payment as failed' })).toBeVisible();
});

test('Back returns to the ticket that was open before', async ({ page }) => {
  await page.goto('/');
  await expect(ticketTitle(page, 'Paid for Team, still on Free')).toBeVisible();
  // This ticket stands low in the list. After Back the browser would return to that place by itself.
  await ticketButton(page, 'Lucas Meyer').scrollIntoViewIfNeeded();
  await expect(ticketTitle(page, 'Paid for Team, still on Free')).not.toBeInViewport();
  await ticketButton(page, 'Lucas Meyer').click();
  await expect(ticketTitle(page, 'Renewal failed, what now?')).toBeInViewport();
  // The link to a part of the page changes the address too, but it is not a ticket.
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(ticketTitle(page, 'Renewal failed, what now?')).toBeAttached();
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/#T-101$/);
  await expect(ticketTitle(page, 'Paid for Team, still on Free')).toBeInViewport();
});

test('Start over asks first and then gives the demo back as it was', async ({ page }) => {
  await openTicket(page, 'T-101');
  await investigate(page);
  await confirmButton(page).click();
  await expect(stamp(page)).toBeVisible();

  const startOver = page.getByRole('button', { name: 'Start over', exact: true });
  await startOver.click();
  await page.getByRole('button', { name: 'Keep them' }).click();
  await expect(stamp(page)).toBeVisible();

  await startOver.click();
  await page.getByRole('button', { name: 'Erase and start over' }).click();
  await expect(receipt(page).getByRole('button', { name: 'Investigate' })).toBeVisible();
  await expect(ticketButton(page, 'Maria Keller')).toContainText('15:06');
  expect(await savedTicket(page, 'T-101')).toMatchObject({ state: 'new', run: null });
});
