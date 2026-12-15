# Batimboa

**Bâtir au pays, en toute confiance.**

Batimboa est un service de suivi de chantier pour la diaspora africaine francophone qui fait construire une maison au pays. La première cible est la diaspora camerounaise en Allemagne. Le propriétaire suit son chantier à distance avec des preuves fiables. Le chef de chantier, sur place, utilise la même application depuis son téléphone.

## Ce que fait l'application

- **Budget** : un estimateur donne une fourchette de coûts au Cameroun selon la ville, la surface et le niveau de finition. Le résultat est découpé en 7 étapes.
- **Documents du chantier** — Le propriétaire peut joindre le titre foncier et le permis de construire à la création du chantier ou plus tard. Il est seul à pouvoir ajouter, télécharger et supprimer ces pièces facultatives. Batimboa les conserve dans PostgreSQL sans vérifier leur validité. Chaque fichier PDF, JPEG ou PNG peut peser jusqu’à 10 Mo. Ces pièces restent séparées des preuves photo et n’interviennent pas dans la validation des étapes.
- **Étapes et paiements** : le chantier avance étape par étape. Le chef déclare une étape terminée, puis le propriétaire la vérifie et la valide avant de payer. Batimboa ne touche jamais l'argent.
- **Preuves photo** : les photos sont prises dans l'application uniquement, sans accès à la galerie. Chaque photo est signée par le téléphone, avec l'heure, la position GPS et l'étape. Une étape ne peut pas être déclarée terminée sans au moins une photo.
- **Défis** : le propriétaire envoie un code à 4 chiffres. Le chef doit l'écrire sur un papier visible dans la photo, dans les 2 heures. Une vieille photo ne peut donc pas servir.
- **Hors ligne** : sans réseau, la photo reste sur le téléphone et part toute seule quand la connexion revient. L'application s'installe comme une app (PWA).
- **Retards et malfaçons** : une alerte apparaît après 10 jours sans photo. Le propriétaire signale le problème, et le chef répond par écrit. Une malfaçon ouverte bloque la validation de l'étape.
- **Discrétion** : le chantier est privé par défaut. Les coordonnées GPS exactes ne quittent jamais le serveur. Un inconnu ne peut même pas savoir qu'un chantier existe.
- **Abonnement** : une formule par chantier, payée par carte sur Stripe. Il y a trois formules : Essentiel (1 chef), Sérénité (3 chefs) et Présence (3 chefs). Les prix de lancement sont de 14,99, 31,99 et 63,99 € par mois, au lieu de 19,99, 39,99 et 79,99 €. On peut payer pour 1 mois, 6 mois (environ −30 %) ou 1 an (environ −40 %). Sans formule, le propriétaire ne peut pas inviter de chef.
- **Parrainage** : chacun a un code. Quand un proche prend sa première formule, le parrain et le filleul reçoivent chacun 5 € de réduction. Il n'y a qu'un seul niveau de parrainage.
- **Chef de chantier** : le propriétaire l'invite avec un code à usage unique (`BAT-…`), valable 7 jours. Le compte du chef est gratuit, il est inclus dans l'abonnement du propriétaire.

## Structure

| Dossier | Contenu |
| --- | --- |
| `apps/api/` | API NestJS 12 avec PostgreSQL 16 (Drizzle ORM), sessions par cookie et limitation des requêtes |
| `apps/web/` | Application Angular 22 (PWA), pour le propriétaire et pour le chef |
| `landing/` | Landing page statique : présentation, estimateur, liste d'attente |

## Lancer le projet en local

### Prérequis

- Node.js 22 ou plus récent
- PostgreSQL 16, installé en local ou lancé avec Docker

### 1. Base de données

Avec Docker :

```bash
docker run -d --name batimboa-db -p 5432:5432 \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16
docker exec batimboa-db createdb -U postgres batimboa
docker exec batimboa-db createdb -U postgres batimboa_test   # pour les tests
```

Avec un PostgreSQL installé sur la machine, il suffit de créer les bases `batimboa` et `batimboa_test`.

### 2. API (port 3000)

```bash
cd apps/api
cp .env.example .env            # adapte DATABASE_URL si besoin
npm install --legacy-peer-deps
npx drizzle-kit migrate         # crée les tables
npm run build
node --env-file=.env dist/main.js
```

Pour vérifier que l'API répond : `curl http://localhost:3000/api/health` doit renvoyer `{"ok":true}`.

### 3. Application web (port 4200)

Dans un second terminal :

```bash
cd apps/web
npm install --legacy-peer-deps
npx ng serve
```

Ouvre ensuite http://localhost:4200. Les appels à `/api` sont relayés vers l'API sur le port 3000.

Pour tester tout le parcours, crée un compte propriétaire et un chantier, puis génère un code d'invitation. Ouvre ensuite une fenêtre de navigation privée, crée un compte chef et rejoins le chantier avec ce code. La caméra et le GPS ne fonctionnent que sur `localhost` ou en HTTPS.

#### Compte de test

| Champ | Valeur |
| --- | --- |
| Prénom | Alex |
| E-mail | `alex@example.test` |
| Mot de passe | `Mboa-Test-4827!` |

Ce compte existe seulement dans ta base locale. Sur une base neuve, crée-le une fois avec « Nouveau compte » et ces valeurs. Ne l'utilise jamais en production et ne réutilise pas ce mot de passe ailleurs.

Sans Stripe configuré, un chantier n'a pas de formule et le propriétaire ne peut pas inviter de chef. Pour tester tout le parcours en local, ajoute `BILLING_DEV_FREE=1` dans `apps/api/.env`, puis relance l'API.

### 4. Landing page

Il n'y a rien à installer : ouvre simplement `landing/index.html` dans un navigateur.

## Variables d'environnement (API)

| Variable | Rôle | Valeur par défaut en local |
| --- | --- | --- |
| `DATABASE_URL` | Connexion PostgreSQL | `postgres://postgres@127.0.0.1:5432/batimboa` |
| `PORT` | Port de l'API | `3000` |
| `WEB_ORIGIN` | Origine autorisée de l'app web (protection CSRF) | `http://localhost:4200` |
| `STORAGE_DIR` | Dossier où les photos sont stockées | `./storage` |
| `APP_URL` | Adresse publique de l'app web (liens de retour Stripe, liens de parrainage) | `http://localhost:4200` |
| `STRIPE_SECRET_KEY` | Clé secrète Stripe. Sans elle, le paiement est désactivé (bouton « bientôt disponible ») | non défini |
| `STRIPE_WEBHOOK_SECRET` | Secret de signature du webhook Stripe | non défini |
| `STRIPE_PORTAL_CONFIGURATION` | Réglages du portail client, créés par le script ci-dessous | non défini |
| `STRIPE_AUTOMATIC_TAX` | `1` pour que Stripe Tax calcule la TVA (à activer d'abord dans Stripe) | non défini |
| `BILLING_SIMULATION` | `1` pour simuler le paiement sans Stripe : la formule s'active tout de suite, sans aucun encaissement. Ignoré si `NODE_ENV=production` | non défini |
| `BILLING_DEV_FREE` | `1` en développement uniquement : chaque chantier se comporte comme s'il avait la formule la plus haute | non défini |
| `COOKIE_INSECURE` | Mettre `1` uniquement si l'app est servie en HTTP ailleurs que sur `localhost` | non défini |

## Activer le paiement Stripe

1. Crée un compte sur https://dashboard.stripe.com et reste en **mode test** pour commencer.
2. Copie la clé secrète (`sk_test_…`) dans `STRIPE_SECRET_KEY`.
3. Crée les formules et les prix dans Stripe (le script peut être relancé sans risque) :
   ```bash
   cd apps/api
   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs
   ```
   Copie l'identifiant de portail affiché dans `STRIPE_PORTAL_CONFIGURATION`.
4. Branche le webhook :
   - en local, avec la Stripe CLI : `stripe listen --forward-to localhost:3000/api/billing/webhook`. Elle affiche le secret `whsec_…`, à mettre dans `STRIPE_WEBHOOK_SECRET` ;
   - en production, crée un endpoint vers `https://ton-domaine/api/billing/webhook`, avec ces événements : `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` et `invoice.paid`.
5. Relance l'API. Pour tester un paiement, utilise la carte de test `4242 4242 4242 4242`.

La carte bancaire ne passe jamais par les serveurs de Batimboa : le paiement se fait sur la page de Stripe. L'état de l'abonnement n'est mis à jour que par les webhooks, dont la signature est vérifiée.

## Tests

```bash
cd apps/api
npm test            # tests unitaires : estimateur, signatures, distances
npm run test:e2e    # parcours complets sur la base batimboa_test
```

La base de test est vidée à chaque lancement. Pour utiliser une autre base, définis `TEST_DATABASE_URL`.

Pour vérifier que l'application web compile : `cd apps/web && npx ng build`.

## Pour la suite

Les prochains chantiers prévus sont :

- les e-mails (vérification du compte, mot de passe oublié) ;
- la comparaison de devis et les visites d'expert ;
- le stockage des photos sur S3 en Europe ;
- le déploiement.
