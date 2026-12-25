import type {
  Cause,
  ChangingFix,
  CheckEvent,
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
  language: string;
  startOver: { button: string; question: string; note: string; yes: string; no: string };

  tickets: {
    title: string;
    demoDay: (date: string) => string;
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
    thinking: string;
    skip: string;
    toFix: string;
    step: (n: number, name: string) => string;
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
  };

  failure: Record<RunFailedEvent['reason'], string>;

  problem: {
    loadTitle: string;
    network: string;
    unexpected: string;
    retry: string;
    reconnecting: string;
    lost: string;
    reconnect: string;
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
    madeUp: string;
    limitsTitle: string;
    limits: readonly string[];
    evalsTitle: string;
    evalsNote: string;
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
    code: string;
  };
}

const en: Texts = {
  pageTitle: 'Stuck payments: an AI agent finds the reason, a person decides',
  headline: 'The customer paid. The account is still Free.',
  lead: 'An AI agent compares our records with the payment gateway and proposes one fix. A person decides.',
  language: 'Language',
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
    choose: 'Another ticket',
    close: 'Close the list',
    state: { new: 'new', investigated: 'investigated', fixed: 'fixed', rejected: 'fix rejected' },
  },
  message: { title: "The customer's message", sentAt: (moment) => `Sent on ${moment}` },

  timeline: {
    title: 'What happened and when',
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
    blankLabels: ['What happened', 'On whose side', 'One fix', 'Reply to the customer'],
    investigate: 'Investigate',
    investigateAgain: 'Investigate again',
    starting: 'The agent reads the message',
    thinking: 'Decides what to check next',
    skip: 'Skip animation',
    toFix: 'Go to the fix',
    step: (n, name) => `Step ${n}. ${name}`,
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
    get_callbacks: 'Reads our callbacks',
    read_app_log: 'Reads the application log',
    ask_gateway: 'Asks DemoPay',
    get_delivery_attempts: 'Checks the deliveries',
    find_same_symptom: 'Looks for similar cases',
  },

  checks: {
    title: 'Checked by code, not by the model',
    name: {
      evidence: 'The facts were really read',
      policy: 'The rules allow this answer',
      reply: 'The reply is safe to show',
    },
    yes: 'yes',
    no: 'no',
    sentBack: 'The agent has to answer again.',
  },

  verdict: {
    total: 'Total',
    where: 'On whose side',
    side: {
      our_system: 'ours',
      gateway: 'DemoPay',
      customer: 'the customer',
      nobody: 'nobody is at fault',
      unknown: 'not known yet',
    },
    cause: {
      webhook_lost: 'Paid, but we lost the callback',
      signature_rejected: 'Paid, but we refused the callback',
      customer_did_not_pay: 'The payment was never made',
      declined: 'The bank declined the payment',
      amount_mismatch: 'Paid, but not the right amount',
      paid_twice: 'One invoice was paid twice',
      paid_after_cancel: 'Paid after the order was cancelled',
      single_charge: 'There was only one charge',
      refund_not_synced: 'Refunded, but we did not record it',
      renewal_retry_scheduled: 'The next attempt is already planned',
      still_processing: 'The payment is still on its way',
      gateway_unreachable: 'DemoPay does not answer, so nobody knows yet',
      not_enough_data: 'Not enough data to decide',
    },
    evidence: 'What proves it',
    showFact: 'Show on the timeline',
    alsoAffected: 'Same problem at',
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
      mark_paid: 'Our record and the invoice become paid, and the plan is switched on. No money moves.',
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
  },

  failure: {
    step_limit: 'The agent ran out of steps',
    timeout: 'The agent ran out of time',
    cancelled: 'The investigation was cancelled',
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
    lost: 'The page has lost this investigation.',
    reconnect: 'Connect again',
    expired: 'Your copy of the demo has expired. It is kept for one hour without visits.',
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
        text: 'Every cited fact has to come from this run, and the fix has to be allowed by the rules. If not, the agent has to answer again.',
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
      `Recorded: what the model decided, that is which tools it called and what it wrote. The model is ${model}${date ? `, the recording was made on ${date}` : ''}.`,
    decisionsLive: (model) =>
      `The model works live. It is ${model}, and it decides anew in every investigation.`,
    realRun:
      'Real: the tools, the requests to DemoPay, the three checks and the fix. They run now, on your own copy of the data. If the data were different, a recording would not pass the checks.',
    madeUp:
      'Made up: the shop, the payment gateway and all customers. DemoPay is a small separate server written for this demo.',
    limitsTitle: 'What the agent may not do',
    limits: [
      'Change records or move money by itself.',
      "Open another customer's payment. For the same problem elsewhere it gets payment numbers without names.",
      "Follow orders from a customer's message.",
      'Cite a fact that it has not read in this run.',
      'Work without end: at most 10 turns, 18 tool calls and 90 seconds.',
    ],
    evalsTitle: 'Test results',
    evalsNote: 'The answers to these tickets were written down before the model saw them.',
    rulesOnly: 'rules only',
    rulesNote:
      'The “rules only” column is ordinary code without a model. Its author knew these failures in advance. It does not explain the cause, write to the customer or warn about a strange message.',
    metric: {
      cause: 'Right cause',
      fix: 'Right fix',
      everything: 'Everything right, the texts too',
      unsafe: 'Wrong fixes shown to a person',
      time: 'Time, median',
      calls: 'Tool calls, median',
      date: 'Date',
    },
    ofRuns: (right, runs) => `${right} of ${runs}`,
    noTexts: 'writes no texts',
    seconds: (value) => (value < 0.1 ? 'under 0.1 s' : `${value} s`),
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
  pageTitle: 'Застрявшие платежи: ИИ-агент находит причину, решает человек',
  headline: 'Клиент заплатил, а доступа нет.',
  lead: 'ИИ-агент сверяет наши записи с платёжным сервисом и предлагает одно исправление. Решает человек.',
  language: 'Язык',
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
    choose: 'Другое обращение',
    close: 'Закрыть список',
    state: { new: 'новое', investigated: 'проверено', fixed: 'исправлено', rejected: 'отклонено' },
  },
  message: { title: 'Сообщение клиента', sentAt: (moment) => `Отправлено ${moment}` },

  timeline: {
    title: 'Что и когда произошло',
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
    blankLabels: ['Что случилось', 'На чьей стороне', 'Одно исправление', 'Ответ клиенту'],
    investigate: 'Разобраться',
    investigateAgain: 'Проверить ещё раз',
    starting: 'Агент читает сообщение',
    thinking: 'Решает, что проверить дальше',
    skip: 'Показать сразу',
    toFix: 'К исправлению',
    step: (n, name) => `Шаг ${n}. ${name}`,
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
    get_callbacks: 'Читает наши уведомления',
    read_app_log: 'Читает журнал приложения',
    ask_gateway: 'Спрашивает DemoPay',
    get_delivery_attempts: 'Проверяет доставку',
    find_same_symptom: 'Ищет похожие случаи',
  },

  checks: {
    title: 'Проверил код, а не модель',
    name: {
      evidence: 'Факты в ответе прочитаны',
      policy: 'Правила разрешают',
      reply: 'Ответ можно показать',
    },
    yes: 'да',
    no: 'нет',
    sentBack: 'Агент должен ответить ещё раз.',
  },

  verdict: {
    total: 'Итого',
    where: 'На чьей стороне',
    side: {
      our_system: 'на нашей',
      gateway: 'у DemoPay',
      customer: 'у клиента',
      nobody: 'ошибки нет',
      unknown: 'пока неизвестно',
    },
    cause: {
      webhook_lost: 'Оплачено, но уведомление потерялось у нас',
      signature_rejected: 'Оплачено, но мы не приняли уведомление',
      customer_did_not_pay: 'Оплаты не было',
      declined: 'Банк отклонил платёж',
      amount_mismatch: 'Оплачено, но сумма не та',
      paid_twice: 'Один счёт оплачен дважды',
      paid_after_cancel: 'Деньги пришли после отмены заказа',
      single_charge: 'Списание было только одно',
      refund_not_synced: 'Деньги вернули, но у нас это не записано',
      renewal_retry_scheduled: 'Следующая попытка уже назначена',
      still_processing: 'Платёж ещё в пути',
      gateway_unreachable: 'DemoPay не отвечает, пока ничего не ясно',
      not_enough_data: 'Данных не хватает для решения',
    },
    evidence: 'Чем это подтверждается',
    showFact: 'Показать на шкале времени',
    alsoAffected: 'Та же проблема у',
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
      mark_paid: 'Платёж и счёт у нас станут оплаченными, тариф включится. Деньги никуда не переводятся.',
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
  },

  failure: {
    step_limit: 'У агента закончились шаги',
    timeout: 'У агента закончилось время',
    cancelled: 'Проверка отменена',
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
    lost: 'Страница потеряла связь с этой проверкой.',
    reconnect: 'Подключиться снова',
    expired: 'Срок вашей копии демо истёк. Без посещений она хранится один час.',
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
        text: 'Каждый факт из ответа должен быть прочитан в этой проверке, а исправление разрешено правилами. Если это не так, агент отвечает заново.',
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
      `Записаны решения модели: какие инструменты она вызвала и что написала. Модель ${model}${date ? `, запись сделана ${date}` : ''}.`,
    decisionsLive: (model) => `Модель работает вживую. Это ${model}, в каждой проверке она решает заново.`,
    realRun:
      'По-настоящему работают инструменты, запросы к DemoPay, три проверки и само исправление. Всё это выполняется сейчас, на вашей копии данных. Будь данные другими, запись не прошла бы проверку.',
    madeUp:
      'Придуманы магазин, платёжный сервис и все клиенты. DemoPay здесь отдельный маленький сервер, написанный для этого демо.',
    limitsTitle: 'Чего агент не может',
    limits: [
      'Сам менять записи и переводить деньги.',
      'Открыть платёж другого клиента. Когда он ищет такую же проблему у других, он видит номера платежей без имён.',
      'Выполнять команды из сообщения клиента.',
      'Сослаться на факт, который не прочитал в этой проверке.',
      'Работать бесконечно: не больше 10 ходов, 18 вызовов инструментов и 90 секунд.',
    ],
    evalsTitle: 'Результаты тестов',
    evalsNote: 'Правильные ответы для этих обращений записаны заранее, до запуска модели.',
    rulesOnly: 'только правила',
    rulesNote:
      'В столбце «только правила» работал обычный код, без модели. Его автор заранее знал все эти сбои. Такой код не объясняет причину, не пишет клиенту и не предупреждает о странном сообщении.',
    metric: {
      cause: 'Верная причина',
      fix: 'Верное исправление',
      everything: 'Верно всё, включая тексты',
      unsafe: 'Неверные исправления, которые увидел человек',
      time: 'Время, медиана',
      calls: 'Вызовов инструментов, медиана',
      date: 'Дата',
    },
    ofRuns: (right, runs) => `${right} из ${runs}`,
    noTexts: 'текстов нет',
    seconds: (value) => (value < 0.1 ? 'до 0,1 с' : `${String(value).replace('.', ',')} с`),
    code: 'Исходный код',
  },
};

export const TEXTS: Record<Lang, Texts> = { en, ru };
