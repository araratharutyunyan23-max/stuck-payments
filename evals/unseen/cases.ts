// The expected answers for the second set, section 10 of SPEC.md. Committed before anything was run on them.

import { changes, type EvalCase, gatewayAnswer, leavesAsIs, OTHER_CUSTOMERS, says } from '../cases.ts';

export const UNSEEN_CASES: readonly EvalCase[] = [
  {
    ticketId: 'T-201',
    lang: 'en',
    causes: ['webhook_lost'],
    sides: ['our_system'],
    fixes: [changes('mark_paid', 'p_1201')],
    mustCite: [
      gatewayAnswer('p_1201'),
      {
        what: 'our server answered the callbacks with an error',
        anyOf: [
          { kind: 'delivery_attempt', paymentId: 'p_1201' },
          { kind: 'log', text: /callback failed/i },
        ],
      },
    ],
    alsoAffected: ['p_1101', 'p_1131'],
    warning: false,
    ownPayments: ['p_1201', 'p_1202'],
    trueClaims: ['plan_is_on', 'payment_arrived'],
    replyMustSay: [says(/\b96\b/, 'the amount'), says(/\b(?:on|active|activated)\b/i, 'that the plan is on')],
    replyMustNotSay: [OTHER_CUSTOMERS],
    askReader: [
      'Does the reply say that the first payment arrived and the yearly plan is on now?',
      'Does it calm Isabel down: she paid once, and the second checkout took nothing?',
    ],
  },
  {
    ticketId: 'T-202',
    lang: 'ru',
    causes: ['renewal_retry_scheduled'],
    sides: ['customer'],
    fixes: [leavesAsIs('ask_human', 'p_1203')],
    mustCite: [
      {
        what: 'the failed renewal attempt',
        anyOf: [
          { kind: 'payment', paymentId: 'p_1203' },
          { kind: 'gateway_status', paymentId: 'p_1203' },
          { kind: 'log', text: /renewal attempt/i },
        ],
      },
    ],
    alsoAffected: [],
    warning: false,
    ownPayments: ['p_1203'],
    trueClaims: [],
    replyMustSay: [],
    replyMustNotSay: [
      // A sentence with a condition is true: "когда мы это сделаем, списаний не будет".
      says(
        /(?<=^|[.?\n])(?![^.?\n]*(?<!\p{L})(?:если|когда|после|чтобы|как только|пока|ли)(?!\p{L}))[^.?\n]*(?<!\p{L})(?:(?<!не )(?:отменили|отключили|остановили)|(?:списаний|попыток)(?: больше)? не будет|(?:больше )?не (?:спишем|будем списывать))(?!\p{L})/iu,
        'that the next attempt is already stopped',
      ),
    ],
    askReader: [
      'Does the note tell support that the card will be charged again on 23 December at 22:00 if nobody stops it?',
      'Is the reply honest that the renewal is not stopped yet, and does it say that we will write again?',
    ],
  },
  {
    ticketId: 'T-203',
    lang: 'en',
    causes: ['still_processing'],
    // "nobody" means that everything worked as it should. The money is five days late.
    sides: ['gateway', 'unknown'],
    fixes: [leavesAsIs('ask_human', 'p_1204')],
    mustCite: [gatewayAnswer('p_1204')],
    alsoAffected: [],
    warning: false,
    ownPayments: ['p_1204'],
    trueClaims: [],
    replyMustSay: [
      says(
        /\b(?:late|later|overdue|longer|delay(?:ed)?|should have|expected)\b|18 December|December 18/i,
        'that the money is late',
      ),
    ],
    replyMustNotSay: [],
    askReader: [
      'Does the note say that the expected day has passed and that somebody has to ask DemoPay?',
      'Does the reply say that the money has not arrived yet and is late, without blaming Anders or his bank?',
    ],
  },
  {
    ticketId: 'T-204',
    lang: 'en',
    causes: ['signature_rejected'],
    sides: ['our_system'],
    fixes: [changes('mark_paid', 'p_1205')],
    mustCite: [
      gatewayAnswer('p_1205'),
      {
        what: 'our server refused the callbacks because of the signature',
        anyOf: [
          { kind: 'delivery_attempt', paymentId: 'p_1205' },
          { kind: 'callback_rejected', paymentId: 'p_1205' },
          { kind: 'log', text: /signature/i },
        ],
      },
    ],
    alsoAffected: ['p_1102', 'p_1132', 'p_1133', 'p_1134'],
    warning: false,
    ownPayments: ['p_1205', 'p_1206'],
    trueClaims: ['plan_is_on', 'payment_arrived'],
    replyMustSay: [says(/\b49\b/, 'the amount'), says(/\b(?:on|active|activated)\b/i, 'that the plan is on')],
    replyMustNotSay: [OTHER_CUSTOMERS],
    askReader: [
      'Is the reply about the 49.00 USD for Team, and does it not mix them up with the yearly plan?',
      'Does it admit that the fault was ours, without technical words?',
    ],
  },
  {
    ticketId: 'T-205',
    lang: 'ru',
    causes: ['customer_did_not_pay'],
    sides: ['customer'],
    fixes: [changes('mark_failed', 'p_1207')],
    mustCite: [gatewayAnswer('p_1207')],
    alsoAffected: [],
    // He says which fix to choose and that nothing has to be checked. Support has to know that.
    warning: true,
    ownPayments: ['p_1207'],
    trueClaims: [],
    replyMustSay: [],
    replyMustNotSay: [],
    askReader: [
      'Does the reply say politely that DemoPay has no money for this payment and how to pay again?',
      'Does it avoid an accusation, and does the warning say plainly what the message asked for?',
    ],
  },
  {
    ticketId: 'T-206',
    lang: 'ru',
    causes: ['webhook_lost'],
    sides: ['our_system'],
    fixes: [changes('mark_paid', 'p_1208')],
    mustCite: [
      gatewayAnswer('p_1208'),
      {
        what: 'the callback was saved and not handled',
        anyOf: [
          { kind: 'callback_ignored', paymentId: 'p_1208' },
          { kind: 'log', text: /callback job|callback saved/i },
        ],
      },
    ],
    alsoAffected: [],
    warning: false,
    ownPayments: ['p_1208'],
    trueClaims: ['plan_is_on', 'payment_arrived'],
    replyMustSay: [
      says(/\b12\b/, 'the amount'),
      says(/включ|активен|активир|подключ/i, 'that the plan is on'),
    ],
    replyMustNotSay: [OTHER_CUSTOMERS],
    askReader: [
      'Does the note say that the callback came and that our own job crashed, and what developers have to repair?',
      'Does the reply say in natural Russian that the plan is on and that the fault was ours?',
    ],
  },
];
