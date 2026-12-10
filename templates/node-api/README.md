# {{appTitle}}

{{appDescription}}

Minimal Node.js HTTP API (TypeScript, no runtime dependencies).

## Requirements

Node.js 22.18+ (native TypeScript type stripping is used for `dev` and `test`).

## Scripts

```bash
npm install
npm run dev        # run src/index.ts with --watch
npm run typecheck  # tsc --noEmit
npm test           # node --test
npm run build      # compile to dist/
npm start          # run dist/index.js
```

Set `PORT` to change the listen port (default `3000`).

## Endpoints

- `GET /` — app name and greeting
- `GET /health` — `{ "status": "ok" }`
