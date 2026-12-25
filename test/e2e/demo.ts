// What every test of the page needs: the visitor's actions by name, and an eye on what the visitor does not see.

import { test as base, expect, type Page } from '@playwright/test';
import type { Proposal, TicketDetails } from '../../shared/types.ts';

interface Options {
  /** Messages in the console that belong to the test. Everything else makes it fail. */
  expectedErrors: RegExp | null;
}

export const test = base.extend<Options>({
  expectedErrors: [null, { option: true }],

  page: async ({ page, baseURL, expectedErrors }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(String(error)));
    page.on('console', (message) => {
      const isBad = message.type() === 'error' || message.type() === 'warning';
      if (isBad && !expectedErrors?.test(message.text())) problems.push(message.text());
    });
    page.on('request', (request) => {
      if (new URL(request.url()).origin !== baseURL) problems.push(`foreign request: ${request.url()}`);
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

export const receipt = (page: Page) => page.getByRole('region', { name: /^(Receipt|Чек)$/ });
export const timeline = (page: Page) =>
  page.getByRole('region', { name: /^(What happened and when|Что и когда произошло)$/ });
/** The exact name, because every line of the evidence is a button too, and one can say "DemoPay confirms". */
export const confirmButton = (page: Page) =>
  receipt(page).getByRole('button', { name: /^(Confirm|Подтвердить)$/ });
/** The heading of a printed step: "3. Asks DemoPay". */
export const step = (page: Page, name: string) => receipt(page).getByText(new RegExp(`^\\d+\\. ${name}$`));
/** The title of the open ticket. */
export const ticketTitle = (page: Page, subject: string) =>
  page.getByRole('heading', { level: 2, name: subject });
export const ticketButton = (page: Page, customer: string) =>
  page.getByRole('navigation').getByRole('button', { name: customer });

export async function openTicket(page: Page, ticketId: string): Promise<void> {
  await page.goto(`/#${ticketId}`);
  // The timeline comes together with the ticket.
  await expect(timeline(page)).toBeVisible();
}

export async function investigate(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^(Investigate|Разобраться)$/ }).click();
  // The draft reply is the last part of the paper. When DemoPay is silent, every question to it takes seconds.
  const lastPart = receipt(page).getByRole('heading', { name: /^(Draft reply|Черновик ответа)/ });
  await expect(lastPart).toBeVisible({ timeout: 20_000 });
}

/** What the server has saved about a ticket, asked with the cookie of this visitor. */
export async function savedTicket(page: Page, ticketId: string): Promise<TicketDetails> {
  const response = await page.request.get(`/api/tickets/${ticketId}`);
  expect(response.ok()).toBe(true);
  return response.json();
}

export async function savedProposal(page: Page, ticketId: string): Promise<Proposal> {
  const { run } = await savedTicket(page, ticketId);
  const verdict = run?.find((event) => event.type === 'verdict');
  if (!verdict?.proposal) throw new Error(`${ticketId} has no proposal`);
  return verdict.proposal;
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const extra = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(extra).toBe(0);
}
