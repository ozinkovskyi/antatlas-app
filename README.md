# antatlas-app

Web application for docs freshness and change visibility for distributed systems.

## Features

- **Freshness dashboard** — every Confluence doc that drifted from its
  underlying code, with the triggering commits inline.
- **Suggested updates** — AI-drafted Confluence edits per stale page,
  reviewed and approved by a human before publish.
- **Review queue** — triage doc↔code matches the engine couldn't
  auto-decide; trusted matches feed the freshness signal.
- **Multi-user collaboration** — Owner / Approver / Viewer roles, an
  orthogonal Champion attribute that scopes approval to service owners,
  and honest attribution on every mutation. Full customer guide:
  [`docs/features/multi-user.md`](https://github.com/ozinkovskyi/antatlas-api/blob/main/docs/features/multi-user.md)
  in the API repo.

## Development

Install dependencies, then run the dev server:

```sh
npm install
npm run dev
```

Build for production with `npm run build`.

Test + lint:

```sh
pnpm test     # vitest
pnpm lint
```

## Companion repository

The backend (Fastify 5 + BullMQ + Prisma 6) lives in
[`antatlas-api`](https://github.com/ozinkovskyi/antatlas-api). The two repos
share branch names; pair them when shipping cross-cutting features.
