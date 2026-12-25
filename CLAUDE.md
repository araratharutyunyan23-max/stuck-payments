# Rules for work in this repository

- `SPEC.md` is the source of truth. If something is missing there, change the specification first and the code second.
- `shared/types.ts` is the contract between the server and the web app. Import the types, do not copy them.
- Before you say that something works, run `npm run check`. For anything visible, open the page and look at it.
- The model never decides what is allowed. Every permission lives in `server/policy.ts` and has a test.
- A test for a new rule has to fail when the rule is removed.
- The server runs from the sources: only syntax that Node can strip (no enums, no parameter properties), imports with the `.ts` extension, `import type` for types.
- Every text a visitor sees exists in English and Russian. Short sentences, no jargon, no dashes used as punctuation.
- All companies, people and payments here are made up. No real names, no real gateways, emails only on `example.com` and `example.org`.
- No secrets in the repository. The API key comes only from the environment.
- No new dependency without a reason written in the commit message.
