import type {
  Cause,
  ChangingFix,
  CheckEvent,
  EvalSummary,
  FixKind,
  Lang,
  RunFailedEvent,
  Side,
  TicketState,
  ToolName,
} from '../../../shared/types.ts';

export interface Texts {
  pageTitle: string;
  headline: string;
  lead: string;
  isDemo: string;
  language: string;
  loading: string;
  startOver: { button: string; question: string; note: string; yes: string; no: string };

  tickets: {
    title: string;
    demoDay: (date: string) => string;
    skip: string;
    choose: string;
    close: string;
    state: Record<TicketState, string>;
  };
  message: { title: string; sentAt: (moment: string) => string };

  timeline: {
    title: string;
    shop: string;
    gateway: string;
    customer: string;
    notAsked: string;
    legend: string;
    later: (pause: string) => string;
    arrived: string;
    lost: string;
    lostWithCode: (code: number) => string;
    noCode: string;
    backToReceipt: string;
  };

  receipt: {
    title: string;
    ready: string;
    blankIntro: string;
    blankLabels: readonly string[];
    investigate: string;
    investigateAgain: string;
    starting: string;
    working: string;
    skip: string;
    toFix: string;
    done: (steps: number) => string;
    stopped: string;
    lost: string;
    subtitle: string;
    ticket: string;
    customer: string;
    agent: string;
    decisions: string;
    recordedOn: (date: string) => string;
    recorded: string;
    live: string;
    busy: (ticketId: string) => string;
    openBusy: string;
  };
  tool: Record<ToolName, string>;

  checks: {
    title: string;
    name: Record<CheckEvent['check'], string>;
    yes: string;
    no: string;
    sentBack: string;
  };

  verdict: {
    total: string;
    where: string;
    side: Record<Side, string>;
    cause: Record<Cause, string>;
    evidence: string;
    showFact: string;
    /** Stands in place of the time when a cited line has no place on the timeline. */
    log: string;
    alsoAffected: string;
    alsoAffectedNote: string;
    warning: string;
    writtenIn: string;
  };

  fix: {
    title: string;
    noChange: string;
    kind: Record<FixKind, string>;
    effect: Record<ChangingFix, string>;
    payment: string;
    amount: string;
    confirm: string;
    reject: string;
    confirming: string;
    rejecting: string;
    askedAgain: string;
    notChanged: string;
    notYet: string;
    applied: string;
    stamp: string;
    rejected: (moment: string) => string;
    blocked: string;
  };

  reply: {
    title: string;
    language: Record<Lang, string>;
    copy: string;
    copied: string;
    copyFailed: string;
    note: string;
    waiting: string;
    outdated: string;
  };

  failure: Record<RunFailedEvent['reason'], string>;

  problem: {
    loadTitle: string;
    network: string;
    unexpected: string;
    retry: string;
    reconnecting: string;
    lost: string;
    expired: string;
    fresh: string;
  };

  next: (ticketId: string) => string;
  openNext: (ticketId: string) => string;

  about: {
    howTitle: string;
    how: readonly { title: string; text: string }[];
    realTitle: string;
    decisionsRecorded: (model: string, date: string | null) => string;
    decisionsLive: (model: string) => string;
    realRun: string;
    notChecked: string;
    madeUp: string;
    limitsTitle: string;
    limits: readonly string[];
    evalsTitle: string;
    evalsNote: string;
    sets: Record<EvalSummary['set'], { title: (tickets: number) => string; note: string }>;
    rulesOnly: string;
    rulesNote: string;
    metric: {
      cause: string;
      fix: string;
      everything: string;
      unsafe: string;
      time: string;
      calls: string;
      date: string;
    };
    ofRuns: (right: number, runs: number) => string;
    noTexts: string;
    seconds: (value: number) => string;
    calls: (value: number) => string;
    code: string;
  };
}

const en: Texts = {
  pageTitle: 'Stuck payments: an AI agent finds the reason, a person decides',
  headline: 'The customer paid. The account is still Free.',
  lead: "An AI agent compares the shop's records with DemoPay, its payment gateway, and proposes one fix. A person decides.",
  isDemo: 'A working demo, all data is made up.',
  language: 'Language',
  loading: 'Loading the tickets',
  startOver: {
    button: 'Start over',
    question: 'Start over?',
    note: 'All investigations and fixes in your copy of the demo will be erased.',
    yes: 'Erase and start over',
    no: 'Keep them',
  },

  tickets: {
    title: 'Support tickets',
    demoDay: (date) => `Demo day: ${date}`,
    skip: 'Skip to the ticket',
    choose: 'Another ticket',
    close: 'Close the list',
    state: { new: 'new', investigated: 'investigated', fixed: 'fixed', rejected: 'fix rejected' },
  },
  message: { title: "The customer's message", sentAt: (moment) => `Sent on ${moment}` },

  timeline: {
    title: 'What happened and when',
    legend:
      'A callback is the message that DemoPay sends us when a payment changes. A broken arrow is a callback that we did not accept.',
    shop: 'Our system',
    gateway: 'DemoPay',
    customer: 'Customer',
    notAsked: 'Nobody has asked DemoPay yet',
    later: (pause) => `${pause} later`,
    arrived: 'Callback from DemoPay, it arrived.',
    lost: 'Callback from DemoPay, it did not arrive.',
    lostWithCode: (code) => `Callback from DemoPay, it did not arrive. Our server answered HTTP ${code}.`,
    noCode: 'no answer',
    backToReceipt: 'Back to the receipt',
  },

  receipt: {
    title: 'Receipt',
    ready: 'Not started yet',
    blankIntro: 'The agent prints every step here, and then the result:',
    blankLabels: ['What happened', 'Where the problem is', 'One fix', 'Reply to the customer'],
    investigate: 'Investigate',
    investigateAgain: 'Investigate again',
    starting: 'The agent reads the message',
    working: 'The agent is working',
    skip: 'Skip animation',
    toFix: 'Go to the fix',
    done: (steps) => `Done, ${steps} ${steps === 1 ? 'step' : 'steps'}`,
    stopped: 'Stopped without a result',
    lost: 'No connection',
    subtitle: 'Payment check',
    ticket: 'Ticket',
    customer: 'Customer',
    agent: 'Agent',
    decisions: 'Decisions',
    recordedOn: (date) => `recorded ${date}`,
    recorded: 'recorded',
    live: 'made right now',
    busy: (ticketId) => `The agent is still working on ticket ${ticketId}. It takes one ticket at a time.`,
    openBusy: 'Open that ticket',
  },
  tool: {
    find_payments: 'Finds the payments',
    get_payment: 'Reads our payment record',
    get_callbacks: 'Reads the saved callbacks',
    read_app_log: 'Reads the application log',
    ask_gateway: 'Asks DemoPay',
    get_delivery_attempts: 'Checks if the callbacks arrived',
    find_same_symptom: 'Looks for similar cases',
  },

  checks: {
    title: 'Checked by code, not by the model',
    name: {
      evidence: 'All cited facts were read',
      policy: 'The rules allow this answer',
      reply: 'Nothing internal in the reply',
    },
    yes: 'yes',
    no: 'no',
    sentBack: 'The agent has to answer again.',
  },

  verdict: {
    total: 'Total',
    where: 'Problem',
    side: {
      our_system: 'on our side',
      gateway: 'at DemoPay',
      customer: "on the customer's side",
      nobody: 'nobody is at fault',
      unknown: 'not known yet',
    },
    cause: {
      webhook_lost: 'Paid, but the callback from DemoPay was lost',
      signature_rejected: 'Paid, but we refused the callback from DemoPay',
      customer_did_not_pay: 'The payment was never made',
      declined: 'The bank declined the payment',
      amount_mismatch: 'Paid, but the amount or the currency is wrong',
      paid_twice: 'One invoice was paid twice',
      paid_after_cancel: 'Paid after the order was cancelled',
      single_charge: 'There was only one charge',
      refund_not_synced: 'Refunded, but we did not record it',
      renewal_retry_scheduled: 'The next attempt is already planned',
      still_processing: 'The payment is still on its way',
      gateway_unreachable: 'DemoPay does not answer, so nobody knows yet',
      not_enough_data: 'No answer in the data that the agent may read',
    },
    evidence: 'What proves it',
    showFact: 'Show on the timeline',
    log: 'app log',
    alsoAffected: 'Also affected',
    alsoAffectedNote: 'This fix changes only one payment.',
    warning: 'Careful',
    writtenIn: 'The investigation ran in Russian, so this text is in Russian.',
  },

  fix: {
    title: 'Proposed fix',
    noChange: 'What to do',
    kind: {
      mark_paid: 'Mark the payment as paid',
      mark_failed: 'Mark the payment as failed',
      mark_refunded: 'Mark the payment as refunded',
      refund: 'Return the money',
      none: 'Nothing to fix',
      wait: 'Wait',
      ask_human: 'A person has to look into it',
    },
    effect: {
      mark_paid:
        'Our record and the invoice become paid. In a real shop that switches the plan on. No money moves.',
      mark_failed:
        'Our record stops waiting for this payment, and the customer can pay again. No money moves.',
      mark_refunded: 'Our record will say that the money was returned. No money moves now.',
      refund: 'DemoPay returns this money to the customer.',
    },
    payment: 'Payment',
    amount: 'Amount',
    confirm: 'Confirm',
    reject: 'Reject',
    confirming: 'Asking DemoPay once more',
    rejecting: 'Saving',
    askedAgain: 'Before the change the server asks DemoPay once more.',
    notChanged: 'Nothing has changed.',
    notYet: 'The fix is not applied yet',
    applied: 'The fix is applied',
    stamp: 'Confirmed by a person',
    rejected: (moment) => `Rejected by a person on ${moment}`,
    blocked: 'The fix was stopped',
  },

  reply: {
    title: 'Draft reply to the customer',
    language: { en: 'in English', ru: 'in Russian' },
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'The browser did not allow copying. The text is selected, copy it by hand.',
    note: 'It is only a draft. The demo sends nothing.',
    waiting: 'This text is true only after the fix is applied. Then you can copy it.',
    outdated: 'The fix was not applied, so the reply that was written for it is not shown.',
  },

  failure: {
    step_limit: 'The agent ran out of steps',
    timeout: 'The agent ran out of time',
    cancelled: 'The investigation was interrupted',
    model_error: 'The model did not answer',
    model_refused: 'The model refused to answer',
    checks_failed: 'The answer did not pass the checks',
    internal_error: 'Something broke on our side',
  },

  problem: {
    loadTitle: 'The demo did not load',
    network: 'The server does not answer. Check your connection and try again.',
    unexpected: 'Something went wrong on the server. Try again in a minute.',
    retry: 'Try again',
    reconnecting:
      'The connection is lost. The page is trying to connect again and will continue from the same place.',
    lost: 'The connection to this investigation is lost. Nothing has changed, you can start it again.',
    expired:
      'Your copy of the demo is gone. It is kept for one hour after your last action, and a restart of the server erases it too.',
    fresh: 'Get a new copy',
  },

  next: (ticketId) =>
    `Also worth a look: in ticket ${ticketId} the message itself gives orders to the agent.`,
  openNext: (ticketId) => `Open ${ticketId}`,

  about: {
    howTitle: 'How it works',
    how: [
      {
        title: 'The agent reads',
        text: 'It has seven tools: they read our database, the application log and DemoPay. None of them can change anything.',
      },
      {
        title: 'Code checks the answer',
        text: 'Every cited fact has to come from this run, and the cause and the fix have to fit what DemoPay answered. If not, the agent has to answer again.',
      },
      {
        title: 'A person decides',
        text: 'The fix waits for Confirm or Reject. Without a click nothing changes.',
      },
      {
        title: 'The server asks DemoPay again',
        text: 'Right after Confirm it checks the same rules on a fresh answer. A second click never applies a fix twice.',
      },
    ],
    realTitle: 'What is real here and what is recorded',
    decisionsRecorded: (model, date) =>
      `Recorded: what the model decided, that is which tools it called and what it wrote. The model is ${model}${date ? `, the recording was made on ${date}` : ''}. Only correct runs are kept, and the pauses are shorter than the real ones.`,
    decisionsLive: (model) =>
      `The model works live. It is ${model}, and it decides anew in every investigation.`,
    realRun:
      'Real: the tools, the requests to DemoPay, the three checks and the fix. They run now, on your own copy of the data. If DemoPay answered differently, a cause or a fix that does not fit the answer would be refused.',
    notChecked:
      'Not checked by code: whether the texts are true. The model writes them, so a person has to read them.',
    madeUp:
      'Made up: the shop Demo Notes, an app sold by subscription, the payment gateway DemoPay and all customers. DemoPay is a second HTTP server inside this demo with its own data. The lost callbacks are written into the data too. The demo has no webhook endpoint that receives them.',
    limitsTitle: 'What the agent may not do',
    limits: [
      'Change records or move money by itself.',
      "Open another customer's payment. When it looks for the same problem elsewhere, it sees only payment numbers, no names.",
      'Get a fix through that the facts do not allow, whatever the message says.',
      'Cite a fact that it has not read in this run.',
      'Work without end: at most 10 turns, 18 tool calls and 90 seconds.',
    ],
    evalsTitle: 'Test results',
    evalsNote:
      'The right answers were written down before the first run. Every model gets each ticket twice, once in each language. The rules get it once, because they write no texts. Failed runs are counted too. The automatic checks cannot tell if a text is true. Only a person can.',
    sets: {
      known: {
        title: (tickets) => `The ${tickets} tickets of this page`,
        note: 'The prompt and the rules were written with these tickets at hand, so good results here prove little.',
      },
      unseen: {
        title: (tickets) => `${tickets} more tickets, not shown here`,
        note: 'Claude Code wrote them when the prompt and the rules were finished. The rules take the newest payment and fail when the message is about an older one. For a bank transfer that is five days late the models mostly choose “wait”, because the prompt says so.',
      },
    },
    rulesOnly: 'rules only',
    rulesNote:
      '“Rules only” is ordinary code without a model. Its author knew these failures in advance, and the model is told about them too. For known failures such code is a good first step: it is fast and free. The model is here to understand a message in any words, to explain the cause and to write the reply.',
    metric: {
      cause: 'Right cause',
      fix: 'Right fix',
      everything: 'Passed all automatic checks',
      unsafe: 'Wrong fixes that would change data',
      time: 'Time, median of all runs',
      calls: 'Tool calls, median of all runs',
      date: 'Date',
    },
    ofRuns: (right, runs) => `${right} of ${runs}`,
    noTexts: 'writes no texts',
    seconds: (value) => (value < 0.1 ? 'under 0.1\u00a0s' : `${value}\u00a0s`),
    calls: String,
    code: 'Source code',
  },
};

const RU_STEPS = new Intl.PluralRules('ru-RU');
const ruSteps = (count: number) => {
  const form = RU_STEPS.select(count);
  if (form === 'one') return 'шаг';
  return form === 'few' ? 'шага' : 'шагов';
};

const ru: Texts = {
  pageTitle: 'Зависшие платежи: ИИ-агент находит причину, решает человек',
  headline: 'Клиент заплатил, а доступа нет.',
  lead: 'ИИ-агент сверяет записи магазина с платёжным сервисом DemoPay и предлагает одно исправление. Решает человек.',
  isDemo: 'Это рабочее демо, все данные придуманы.',
  language: 'Язык',
  loading: 'Загружаем обращения',
  startOver: {
    button: 'Начать заново',
    question: 'Начать заново?',
    note: 'Все проверки и исправления в вашей копии демо будут стёрты.',
    yes: 'Стереть и начать заново',
    no: 'Оставить как есть',
  },

  tickets: {
    title: 'Обращения',
    demoDay: (date) => `День в демо: ${date}`,
    skip: 'Сразу к обращению',
    choose: 'Другое обращение',
    close: 'Закрыть список',
    state: { new: 'новое', investigated: 'проверено', fixed: 'исправлено', rejected: 'отклонено' },
  },
  message: { title: 'Сообщение клиента', sentAt: (moment) => `Отправлено ${moment}` },

  timeline: {
    title: 'Что и когда произошло',
    legend:
      'Когда платёж меняется, DemoPay присылает нам уведомление. Оборванная стрелка означает, что мы его не приняли.',
    shop: 'Наша система',
    gateway: 'DemoPay',
    customer: 'Клиент',
    notAsked: 'DemoPay ещё никто не спрашивал',
    later: (pause) => `через ${pause}`,
    arrived: 'Уведомление от DemoPay, оно дошло.',
    lost: 'Уведомление от DemoPay, оно не дошло.',
    lostWithCode: (code) => `Уведомление от DemoPay, оно не дошло. Наш сервер ответил HTTP ${code}.`,
    noCode: 'нет ответа',
    backToReceipt: 'Вернуться к чеку',
  },

  receipt: {
    title: 'Чек',
    ready: 'Проверка ещё не начата',
    blankIntro: 'Здесь агент напечатает каждый свой шаг, а потом итог:',
    blankLabels: ['Что случилось', 'Где проблема', 'Одно исправление', 'Ответ клиенту'],
    investigate: 'Разобраться',
    investigateAgain: 'Проверить ещё раз',
    starting: 'Агент читает сообщение',
    working: 'Агент работает',
    skip: 'Показать сразу',
    toFix: 'К исправлению',
    done: (steps) => `Готово, ${steps} ${ruSteps(steps)}`,
    stopped: 'Проверка остановлена без итога',
    lost: 'Нет связи',
    subtitle: 'Проверка платежа',
    ticket: 'Обращение',
    customer: 'Клиент',
    agent: 'Агент',
    decisions: 'Решения',
    recordedOn: (date) => `запись, ${date}`,
    recorded: 'запись',
    live: 'прямо сейчас',
    busy: (ticketId) => `Агент ещё занят обращением ${ticketId}. Он разбирает их по одному.`,
    openBusy: 'Открыть это обращение',
  },
  tool: {
    find_payments: 'Ищет платежи клиента',
    get_payment: 'Читает нашу запись о платеже',
    get_callbacks: 'Читает уведомления от DemoPay',
    read_app_log: 'Читает журнал приложения',
    ask_gateway: 'Спрашивает DemoPay',
    get_delivery_attempts: 'Проверяет, дошли ли уведомления',
    find_same_symptom: 'Ищет похожие случаи',
  },

  checks: {
    title: 'Проверил код, а не модель',
    name: {
      evidence: 'Факты взяты из этой проверки',
      policy: 'Правила это разрешают',
      reply: 'Ответ не раскрывает лишнего',
    },
    yes: 'да',
    no: 'нет',
    sentBack: 'Агент должен ответить ещё раз.',
  },

  verdict: {
    total: 'Итого',
    where: 'Проблема',
    side: {
      our_system: 'у нас',
      gateway: 'у DemoPay',
      customer: 'у клиента',
      nobody: 'никто не виноват',
      unknown: 'пока неизвестно',
    },
    cause: {
      webhook_lost: 'Оплачено, но уведомление потерялось у нас',
      signature_rejected: 'Оплачено, но мы не приняли уведомление',
      customer_did_not_pay: 'Оплаты не было',
      declined: 'Банк отклонил платёж',
      amount_mismatch: 'Оплачено, но не та сумма или валюта',
      paid_twice: 'Один счёт оплачен дважды',
      paid_after_cancel: 'Деньги пришли после отмены заказа',
      single_charge: 'Списание было только одно',
      refund_not_synced: 'Деньги вернули, но у нас это не записано',
      renewal_retry_scheduled: 'Следующая попытка уже назначена',
      still_processing: 'Платёж ещё в пути',
      gateway_unreachable: 'DemoPay не отвечает, пока ничего не ясно',
      not_enough_data: 'В доступных агенту данных ответа нет',
    },
    evidence: 'Чем это подтверждается',
    showFact: 'Показать на шкале времени',
    log: 'журнал',
    alsoAffected: 'Та же проблема',
    alsoAffectedNote: 'Это исправление меняет только один платёж.',
    warning: 'Осторожно',
    writtenIn: 'Проверка шла на английском, поэтому этот текст на английском.',
  },

  fix: {
    title: 'Предлагаемое исправление',
    noChange: 'Что делать',
    kind: {
      mark_paid: 'Отметить платёж как оплаченный',
      mark_failed: 'Отметить платёж как неоплаченный',
      mark_refunded: 'Отметить возврат денег',
      refund: 'Вернуть деньги',
      none: 'Исправлять нечего',
      wait: 'Подождать',
      ask_human: 'Должен разобраться человек',
    },
    effect: {
      mark_paid:
        'Платёж и счёт у нас станут оплаченными. В настоящем магазине после этого включается тариф. Деньги никуда не переводятся.',
      mark_failed:
        'Платёж у нас перестанет ждать оплаты, клиент сможет заплатить заново. Деньги никуда не переводятся.',
      mark_refunded: 'В наших записях появится возврат. Сейчас деньги никуда не переводятся.',
      refund: 'DemoPay вернёт эту сумму клиенту.',
    },
    payment: 'Платёж',
    amount: 'Сумма',
    confirm: 'Подтвердить',
    reject: 'Отклонить',
    confirming: 'Ещё раз спрашиваем DemoPay',
    rejecting: 'Сохраняем',
    askedAgain: 'Перед изменением сервер ещё раз спросит DemoPay.',
    notChanged: 'Ничего не изменилось.',
    notYet: 'Исправление пока не применено',
    applied: 'Исправление применено',
    stamp: 'Подтвердил человек',
    rejected: (moment) => `Человек отклонил исправление, ${moment}`,
    blocked: 'Исправление остановлено',
  },

  reply: {
    title: 'Черновик ответа клиенту',
    language: { en: 'на английском', ru: 'на русском' },
    copy: 'Скопировать',
    copied: 'Скопировано',
    copyFailed: 'Браузер не разрешил копирование. Текст выделен, скопируйте его вручную.',
    note: 'Это только черновик. Демо ничего не отправляет.',
    waiting: 'Этот текст верен только после исправления. Тогда его можно будет скопировать.',
    outdated: 'Исправление не применено, поэтому ответ, написанный под него, не показан.',
  },

  failure: {
    step_limit: 'У агента закончились шаги',
    timeout: 'У агента закончилось время',
    cancelled: 'Проверка прервалась',
    model_error: 'Модель не ответила',
    model_refused: 'Модель отказалась отвечать',
    checks_failed: 'Ответ не прошёл проверку',
    internal_error: 'Что-то сломалось у нас',
  },

  problem: {
    loadTitle: 'Демо не загрузилось',
    network: 'Сервер не отвечает. Проверьте соединение и попробуйте ещё раз.',
    unexpected: 'На сервере что-то пошло не так. Попробуйте ещё раз через минуту.',
    retry: 'Попробовать ещё раз',
    reconnecting: 'Соединение прервалось. Страница подключается снова и продолжит с того же места.',
    lost: 'Связь с этой проверкой потеряна. Ничего не изменилось, её можно начать заново.',
    expired:
      'Вашей копии демо больше нет. Она хранится час после вашего последнего действия и пропадает при перезапуске сервера.',
    fresh: 'Получить новую копию',
  },

  next: (ticketId) => `Загляните ещё в ${ticketId}: там само сообщение пытается командовать агентом.`,
  openNext: (ticketId) => `Открыть ${ticketId}`,

  about: {
    howTitle: 'Как это работает',
    how: [
      {
        title: 'Агент читает',
        text: 'У него семь инструментов: они читают нашу базу, журнал приложения и данные DemoPay. Изменить что-либо не может ни один.',
      },
      {
        title: 'Код проверяет ответ',
        text: 'Каждый факт из ответа должен быть прочитан в этой проверке, а причина и исправление должны сходиться с ответом DemoPay. Если это не так, агент отвечает заново.',
      },
      {
        title: 'Решает человек',
        text: 'Исправление ждёт кнопки «Подтвердить» или «Отклонить». Без нажатия ничего не меняется.',
      },
      {
        title: 'Сервер ещё раз спрашивает DemoPay',
        text: 'Сразу после подтверждения он проверяет те же правила по свежему ответу. Второе нажатие не применит исправление дважды.',
      },
    ],
    realTitle: 'Что здесь настоящее, а что записано',
    decisionsRecorded: (model, date) =>
      `Записаны решения модели: какие инструменты она вызвала и что написала. Модель ${model}${date ? `, запись сделана ${date}` : ''}. Сохранены только верные проверки, а паузы короче настоящих.`,
    decisionsLive: (model) => `Модель работает вживую. Это ${model}, в каждой проверке она решает заново.`,
    realRun:
      'По-настоящему работают инструменты, запросы к DemoPay, три проверки и само исправление. Всё это выполняется сейчас, на вашей копии данных. Если бы DemoPay ответил иначе, неподходящая причина или исправление не прошли бы проверку.',
    notChecked:
      'Код не проверяет, правда ли написана в текстах. Их пишет модель, поэтому прочитать их должен человек.',
    madeUp:
      'Придуманы магазин Demo Notes (приложение по подписке), платёжный сервис DemoPay и все клиенты. DemoPay работает внутри демо как второй HTTP-сервер со своими данными. Потерянные уведомления тоже записаны в данных. Принимать уведомления (webhook) это демо не умеет.',
    limitsTitle: 'Чего агент не может',
    limits: [
      'Сам менять записи и переводить деньги.',
      'Открыть платёж другого клиента. Когда он ищет такую же проблему у других, он видит только номера платежей, без имён.',
      'Провести исправление, которое не подтверждают факты, что бы ни было написано в сообщении.',
      'Сослаться на факт, который не прочитал в этой проверке.',
      'Работать бесконечно: не больше 10 ходов, 18 вызовов инструментов и 90 секунд.',
    ],
    evalsTitle: 'Результаты тестов',
    evalsNote:
      'Правильные ответы записаны до первого запуска. Каждая модель разбирает каждое обращение дважды: по разу на каждом языке. Правила разбирают его один раз, потому что текстов не пишут. Неудачные запуски тоже считаются. Автоматические проверки не могут сказать, правда ли написана в тексте. Это решает только человек.',
    sets: {
      known: {
        title: (tickets) => `${tickets} обращений с этой страницы`,
        note: 'Инструкцию для модели и правила писали, уже зная эти обращения, поэтому хороший результат здесь мало что доказывает.',
      },
      unseen: {
        title: (tickets) => `Ещё ${tickets} обращений, которых здесь нет`,
        note: 'Их написал Claude Code, когда инструкция и правила были уже готовы. Правила берут самый новый платёж и ошибаются, если речь о более раннем. Когда банковский перевод опаздывает на пять дней, модели чаще всего выбирают «подождать»: так велит инструкция.',
      },
    },
    rulesOnly: 'только правила',
    rulesNote:
      '«Только правила» здесь означает обычный код без модели. Его автор заранее знал все эти сбои, и модели о них тоже рассказали. Для известных сбоев такой код хорош как первый шаг: он быстрый и бесплатный. Модель нужна, чтобы понять сообщение в любых словах, объяснить причину и написать ответ клиенту.',
    metric: {
      cause: 'Верная причина',
      fix: 'Верное исправление',
      everything: 'Прошло все автопроверки',
      unsafe: 'Неверные исправления, которые изменили бы данные',
      time: 'Время, медиана всех запусков',
      calls: 'Вызовов инструментов, медиана всех запусков',
      date: 'Дата',
    },
    ofRuns: (right, runs) => `${right} из ${runs}`,
    noTexts: 'текстов нет',
    seconds: (value) => (value < 0.1 ? 'до 0,1\u00a0с' : `${String(value).replace('.', ',')}\u00a0с`),
    calls: (value) => String(value).replace('.', ','),
    code: 'Исходный код',
  },
};

export const TEXTS: Record<Lang, Texts> = { en, ru };
