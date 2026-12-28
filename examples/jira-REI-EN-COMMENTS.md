# REI-EN-COMMENTS: English comments in vector-store.ts and mtplx-provider.ts

Type: Chore
Priority: Low

## Description

AGENTS.md says code is in English, comments included. Two source files still have their comments
in Spanish:

- `src/context/rag/vector-store.ts`: the class doc and the docs of persist, upsert, cosine
  similarity and the three delete/garbage-collect methods, plus two inline comments.
- `src/providers/mtplx-provider.ts`: part of the file header and the comment that explains why
  `chat_template_kwargs` is sent.

Translate them. Keep what they say, especially the verified facts in mtplx-provider.ts: MTPLX
forwards `chat_template_kwargs` to the template, `enable_thinking:false` turned thinking off
completely (`reasoning_tokens=0`), it is the only way to send Qwen3.8 its reasoning level, and
`MTPLX_TEMPLATE_KWARGS=false` turns it off.

This change has no behaviour, so there is no regression test to write: the checks are that only
comments changed and that the build and tests still pass.

## Acceptance criteria

- [ ] AC1: Every comment in `src/context/rag/vector-store.ts` is in English and says what the
  Spanish one said.
- [ ] AC2: Every comment in `src/providers/mtplx-provider.ts` is in English and keeps the verified
  facts listed in the description.
- [ ] AC3: Only comment lines change in those two files: no code, string literal or identifier.
- [ ] AC4: No other file changes.
- [ ] AC5: `npx tsc --noEmit`, `npm run build` and `npx vitest run` pass.

## Out of scope

Spanish in other files, and any wording change to comments that are already in English.
