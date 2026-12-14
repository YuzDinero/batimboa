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

## Preuves photo et hors ligne

- Le chef prend la photo dans l'app (caméra uniquement, pas de galerie). Le téléphone la signe avec sa propre clé P-256 (non exportable, gardée dans IndexedDB) avec l'heure, la position GPS et l'étape.
- Sans réseau, la photo signée reste dans une file d'attente (IndexedDB) et part toute seule au retour du réseau, au retour dans l'app, ou chaque minute.
- Le propriétaire peut envoyer un défi : un code à 4 chiffres que le chef écrit sur un papier dans la photo (valable 2 h).
- Une étape ne peut pas être déclarée terminée sans au moins une photo.
- L'app est une PWA (service worker Angular) : elle s'ouvre sans réseau. Les polices sont hébergées par l'app (pas de Google Fonts, RGPD).
