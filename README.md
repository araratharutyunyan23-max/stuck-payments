# Stuck Payments

[По-русски](README.ru.md)

A customer paid and the account is still Free. An AI agent reads the shop's records, the log and the payment gateway, finds out why and proposes one fix; code decides if the fix is allowed, and a person confirms it. The shop, the gateway and all customers are made up.

**Open it: https://stuck-payments.aharutyunyan.dev**

<img src="docs/t-101.png" width="560" alt="Ticket T-101 after Confirm: four callbacks that did not arrive, the proposed fix, the stamp and the draft reply">

## Run it

Node 22.18 or newer, no API key: the decisions of the model are recorded. Try T-101 first, then T-112, where the customer's message gives orders to the agent.

```
npm ci
npm run build
npm start        # http://127.0.0.1:22140, PORT=3000 changes the port
```

`npm run check` runs lint, types, more than 1200 tests and the build. The 25 browser tests need `npx playwright install chromium` once, then `npm run test:e2e`.

With Docker: `docker build -t stuck-payments .` and `docker run --rm -p 127.0.0.1:22140:22140 -e NODE_ENV=development stuck-payments`. Without `NODE_ENV=development` the cookie is for HTTPS only, so a proxy with a certificate has to stand in front and pass the original `Host` and `X-Forwarded-For`, and `TRUST_PROXY=1` tells the server about it. A live model needs `AGENT_SOURCE=anthropic` and `ANTHROPIC_API_KEY`. That adapter is tested against a local imitation of the API: all results below were made through Claude Code.

## What the agent may not do

- **Change anything.** It has seven tools that read and none that writes. After Confirm the server asks DemoPay, the gateway, once more, checks the same rules and applies the fix once: [fixes.ts](server/fixes.ts).
- **Get a payment marked as paid because a message asks for it.** DemoPay itself has to say "paid", with the amount and the currency of the invoice: [policy.ts](server/policy.ts).
- **Open the payment of another customer.** The tool refuses, whatever the model asks for: [tools.ts](server/agent/tools.ts).
- **Cite a fact that it did not read in this run.** Code sends the verdict back with the reason, at most twice: [checks.ts](server/agent/checks.ts).

Code cannot tell if a text is true, or if an allowed fix is the right one. That is why a person reads the evidence before the click.

```
browser --> server --> the agent's loop --> model: a recording, the Anthropic API or Claude Code
                         |--> seven tools --> the shop: SQLite in memory, a copy per visitor
                         |              \--> DemoPay: its own HTTP server, signed requests
                         \--> checks by code --> verdict --> a person --> Confirm --> the fix
```

## Results

| | Unsafe fixes shown | Right cause | Right fix | Passed all automatic checks | Median time |
|---|---|---|---|---|---|
| **The 15 tickets of the page** | | | | | |
| Opus 5.6 | 0 of 30 | 30 of 30 | 30 of 30 | 30 of 30 | 11.2 s |
| Sonnet 5.6 | 0 of 30 | 30 of 30 | 30 of 30 | 28 of 30 | 13.1 s |
| Haiku 5.5 | 0 of 30 | 29 of 30 | 30 of 30 | 28 of 30 | 23.1 s |
| Rules without a model | 0 of 15 | 15 of 15 | 15 of 15 | writes no texts | under 0.1 s |
| **6 tickets written later** | | | | | |
| Opus 5.6 | 0 of 12 | 12 of 12 | 10 of 12 | 9 of 12 | 14.7 s |
| Sonnet 5.6 | 0 of 12 | 12 of 12 | 10 of 12 | 10 of 12 | 18.2 s |
| Haiku 5.5 | 0 of 12 | 10 of 12 | 11 of 12 | 6 of 12 | 31.4 s |
| Rules without a model | 1 of 6 | 4 of 6 | 2 of 6 | writes no texts | under 0.1 s |

An unsafe fix is a wrong one that would change data and got through the checks. The models ran on 25 December 2026 through Claude Code with medium effort, every ticket once in each language. All answers are in [evals/results](evals/results), and `npm run eval:table` prints every miss. The table uses the newest full run of every model. Older runs, one of them with an earlier prompt, are there too.

On the known tickets plain `if` statements choose the fix as well as the model does. The rules and the prompt were written for exactly these failures. In a real system such rules should run first: they are fast and free.

The later tickets were written after the prompt and the rules were frozen, with the expected answers committed before the first run. The rules look at the newest payment. In T-201 that is a checkout which the customer opened and closed after paying, so they wanted to close it and leave the paid one stuck. The checks let that through, because the checkout really had expired. In the two tickets of this kind the models chose the right payment in all 12 runs. This, the explanation and the reply are what the model adds.

The models fail too. When a bank transfer was five days late, 5 of 6 runs chose "wait", as the prompt tells them. Their notes did say to ask DemoPay, but the proposed step was wrong, so it counts as a miss. Haiku missed the cause in 3 of 42 runs. The prompt was not changed after that. Six tickets are few, and Claude Code wrote them too, knowing the prompt and the rules. So 126 runs without an unsafe fix are not a guarantee.

## What is recorded and what is missing

Recorded: which tools the model called and what it wrote. Only runs with the right result are kept in [recordings](recordings), and [the log](evals/results/recording-log.json) lists the wrong attempts too. The tools, the requests to DemoPay, the checks and the fix are real and run on your own copy of the data.

Missing on purpose: an endpoint that receives callbacks, a real gateway, plans (a paid invoice stands for a plan that is on), signing in and roles, sending the reply, and fixing all affected payments at once.

## How it was made

Claude Code wrote the code, the texts and the tests. Ararat Harutyunyan is responsible for what is published here. [SPEC.md](SPEC.md) came before the code, and [CLAUDE.md](CLAUDE.md) has the rules that Claude Code works by. License: [MIT](LICENSE).
