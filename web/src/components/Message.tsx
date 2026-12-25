import type { TicketDetails } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import { formatMoment, keepTogether } from '../lib/format.ts';

export function Message({ ticket }: { ticket: TicketDetails }) {
  const { lang, t } = useLanguage();
  return (
    <section
      aria-labelledby="message-subject"
      className="bg-panel px-4 pt-3.5 pb-5 [grid-area:message] split:ps-6 split:pt-4 desk:px-8"
    >
      <h2
        id="message-subject"
        lang={ticket.lang}
        className="text-xl leading-snug font-[650] tracking-[-0.01em]"
      >
        {ticket.subject}
      </h2>
      <p className="mt-1 text-sm text-muted">
        <span className="hidden desk:inline">
          <span className="font-mono text-[0.8125rem] text-ink">{ticket.id}</span> {ticket.customerName},{' '}
        </span>
        <span className="break-all">{ticket.customerEmail}</span>.{' '}
        {keepTogether(t.message.sentAt(formatMoment(ticket.createdAt, lang)))}
      </p>
      <h3 className="sr-only">{t.message.title}</h3>
      <blockquote lang={ticket.lang} className="mt-4 max-w-[60ch] whitespace-pre-line">
        {ticket.message}
      </blockquote>
    </section>
  );
}
