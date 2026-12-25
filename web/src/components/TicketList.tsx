import { useState } from 'react';
import type { TicketState, TicketSummary } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import { formatDate, shortTime } from '../lib/format.ts';

interface TicketListProps {
  tickets: readonly TicketSummary[];
  selectedId: string | null;
  demoNow: string;
  onSelect: (ticketId: string) => void;
}

/** A list beside the case on wide screens, one line that opens the list on the others. */
export function TicketList({ tickets, selectedId, demoNow, onSelect }: TicketListProps) {
  const { lang, t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const selected = tickets.find((ticket) => ticket.id === selectedId);

  return (
    <nav aria-labelledby="tickets-title" className="[grid-area:tickets]">
      <div className="hidden h-14 flex-col justify-center border-b border-line ps-6 pe-4 desk:flex">
        <h2 id="tickets-title" className="text-[0.9375rem] leading-tight font-semibold">
          {t.tickets.title}
        </h2>
        <p className="text-[0.8125rem] text-muted">{t.tickets.demoDay(formatDate(demoNow, lang))}</p>
      </div>

      {selected && (
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls="tickets"
          onClick={() => setIsOpen(!isOpen)}
          className="flex min-h-12 w-full cursor-pointer flex-wrap items-center justify-between gap-x-4 border-y border-line px-4 py-2 text-start hover:bg-panel split:px-6 desk:hidden"
        >
          <span className="min-w-0">
            <span className="font-mono text-[0.8125rem]">{selected.id}</span>{' '}
            <span className="font-semibold">{selected.customerName}</span>
          </span>
          <span className="shrink-0 text-[0.9375rem] text-stamp underline underline-offset-[0.2em]">
            {isOpen ? t.tickets.close : t.tickets.choose}
          </span>
        </button>
      )}

      <ul id="tickets" className={`${isOpen ? '' : 'hidden'} desk:block`}>
        {tickets.map((ticket) => (
          <li key={ticket.id}>
            <button
              type="button"
              aria-current={ticket.id === selectedId || undefined}
              onClick={() => {
                onSelect(ticket.id);
                setIsOpen(false);
              }}
              className="block w-full cursor-pointer border-b border-line px-4 py-2.5 text-start hover:bg-panel/60 focus-visible:relative focus-visible:-outline-offset-2 aria-[current]:bg-panel split:px-6 desk:pe-4"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-mono text-xs text-muted">{ticket.id}</span>{' '}
                  <span className="font-semibold">{ticket.customerName}</span>
                </span>
                <TicketMark state={ticket.state} createdAt={ticket.createdAt} />
              </span>
              <span lang={ticket.lang} className="block text-sm leading-snug text-muted">
                {ticket.subject}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const STATE_COLOR: Record<TicketState, string> = {
  new: '',
  investigated: 'text-ink',
  fixed: 'text-good',
  rejected: 'text-ink',
};

function TicketMark({ state, createdAt }: { state: TicketState; createdAt: string }) {
  const { t } = useLanguage();
  if (state === 'new') {
    return <span className="shrink-0 font-mono text-xs text-muted">{shortTime(createdAt)}</span>;
  }
  return (
    <span className={`shrink-0 text-[0.8125rem] font-semibold ${STATE_COLOR[state]}`}>
      {t.tickets.state[state]}
    </span>
  );
}
