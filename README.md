# Batimboa

Suivi de chantier vérifié et discret pour la diaspora qui construit au pays.

- `landing/` : landing page statique (liste d'attente, estimateur).
- `apps/api/` : API NestJS 12 + PostgreSQL (Drizzle). Comptes et sessions avec `@nestjs/authentication`, limitation des requêtes, contrôle d'accès par chantier.
- `apps/web/` : application Angular 22 (PWA à venir), pour le propriétaire et le chef de chantier.

## Lancer en local

```bash
# PostgreSQL 16 en local, base "batimboa"
cd apps/api
cp .env.example .env
npm install --legacy-peer-deps
npx drizzle-kit migrate
npm run build && node --env-file=.env dist/main.js   # http://localhost:3000/api

cd ../web
npm install
npx ng serve   # http://localhost:4200, /api est relayé vers l'API
```

## Tests

```bash
cd apps/api
npm test                                   # tests unitaires
npx vitest run --config ./vitest.config.e2e.ts   # parcours complet sur PostgreSQL (base batimboa_test)
```
