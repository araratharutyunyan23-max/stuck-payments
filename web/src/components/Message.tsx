import type { TicketDetails } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import { scrollBehavior } from '../lib/browser.ts';
import { formatMoment, keepTogether } from '../lib/format.ts';
import { InvestigateButton } from './InvestigateButton.tsx';

const TITLE_ID = 'message-subject';

/** Puts the focus on the title of the ticket and scrolls only if the title is out of sight. */
export function goToMessage(): void {
  const title = document.getElementById(TITLE_ID);
  if (!title) return;
  const { top, bottom } = title.getBoundingClientRect();
  if (top < 0 || bottom > innerHeight) title.scrollIntoView({ behavior: scrollBehavior() });
  title.focus({ preventScroll: true });
}

interface MessageProps {
  ticket: TicketDetails;
  canStart: boolean;
  isStarting: boolean;
  onInvestigate: () => void;
}

export function Message({ ticket, canStart, isStarting, onInvestigate }: MessageProps) {
  const { lang, t } = useLanguage();
  return (
    <section
      aria-labelledby={TITLE_ID}
      className="bg-panel px-4 pt-3.5 pb-5 [grid-area:message] split:ps-6 split:pt-4 desk:px-8"
    >
      <h2
        id={TITLE_ID}
        tabIndex={-1}
        lang={ticket.lang}
        className="scroll-mt-16 text-xl leading-snug font-[650] tracking-[-0.01em]"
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
      {canStart && (
        // On a phone the receipt begins below the screen. On wide screens it has this button itself.
        <div className="sticky bottom-0 -mx-4 mt-4 -mb-5 border-t border-line bg-panel px-4 py-3 split:hidden">
          <InvestigateButton isStarting={isStarting} onPress={onInvestigate} />
        </div>
      )}
    </section>
  );
}
