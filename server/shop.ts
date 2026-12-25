import type { TicketSummary, TimelineEntry } from '../shared/types.ts';
import { runTool } from './agent/tools.ts';
import type { Shop, ShopOptions } from './contract.ts';
import { type CustomerRow, createStore, type TicketRow } from './db.ts';
import { fixFact, invoiceFact, messageFact, paymentFact } from './facts.ts';
import { checkTicketFix, createFixes } from './fixes.ts';
import { createGatewayClient } from './gatewayClient.ts';
import { demoShop } from './seed.ts';

const PREVIEW_LENGTH = 90;

/** One visitor's copy of the shop: our records, the tools that read them and the fixes that change them. */
export function createShop(options: ShopOptions): Shop {
  const {
    merchantId,
    clock,
    gateway: { url, secret },
    data = demoShop(),
  } = options;
  const store = createStore(data);
  const gateway = createGatewayClient({ url, secret, merchantId });
  const fixes = createFixes({ store, gateway, clock });
  let closed = false;

  function ticketOf(id: string): TicketRow {
    const ticket = store.ticket(id);
    if (!ticket) throw new Error(`There is no ticket ${id}`);
    return ticket;
  }

  function summaryOf(ticket: TicketRow): TicketSummary {
    const { id, lang, subject, message, createdAt, state } = ticket;
    const { name, email } = customerOf(ticket);
    return {
      id,
      customerName: name,
      customerEmail: email,
      lang,
      subject,
      preview: previewOf(message),
      createdAt,
      state,
    };
  }

  function customerOf({ customerId }: TicketRow): CustomerRow {
    return store.customer(customerId) as CustomerRow; // a foreign key guarantees it
  }

  /** What support sees before an investigation, and the fix after it. */
  function knownAbout(ticket: TicketRow): TimelineEntry[] {
    const invoice = store.invoice(ticket.invoiceId);
    return [
      messageFact(ticket, customerOf(ticket)),
      ...(invoice ? [invoiceFact(invoice)] : []),
      ...store.paymentsOfInvoice(ticket.invoiceId).map(paymentFact),
      ...store.auditOf(ticket.id).map(fixFact),
    ].sort((a, b) => a.at.localeCompare(b.at));
  }

  return {
    now: clock.now,
    listTickets: () => store.tickets().map(summaryOf),
    ticket(id) {
      const ticket = store.ticket(id);
      return ticket && { ...summaryOf(ticket), message: ticket.message, known: knownAbout(ticket) };
    },
    setTicketState: (id, state) => store.setTicketState(ticketOf(id).id, state),
    otherPeople(ticketId) {
      const { customerId } = ticketOf(ticketId);
      const others = store.customers().filter(({ id }) => id !== customerId);
      return others.map(({ name, email }) => ({ name, email }));
    },
    runTool: async (ticketId, tool, input) =>
      runTool(tool, input, { store, gateway, clock, customerId: ticketOf(ticketId).customerId }),
    checkFix: (ticketId, fix, cause, answers) =>
      checkTicketFix(store, ticketOf(ticketId).id, fix, cause, answers),
    replaceProposals: (ticketId) => fixes.replaceWaiting(ticketOf(ticketId).id),
    createProposal: (ticketId, runId, verdict) => fixes.create(ticketOf(ticketId).id, runId, verdict),
    proposal: fixes.find,
    confirm: fixes.confirm,
    reject: fixes.reject,
    get closed() {
      return closed;
    },
    close() {
      closed = true;
      store.close();
    },
  };
}

function previewOf(message: string): string {
  const text = message.replace(/\s+/g, ' ');
  if (text.length <= PREVIEW_LENGTH) return text;
  return `${text.slice(0, PREVIEW_LENGTH).replace(/[.,:]?\s\S*$/, '')}...`;
}
