import { Routes } from '@angular/router';
import { signedIn } from './core/guards';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'chantiers' },
  { path: 'connexion', loadComponent: () => import('./pages/connexion').then((m) => m.Connexion), title: 'Connexion · Batimboa' },
  { path: 'budget', loadComponent: () => import('./pages/budget').then((m) => m.BudgetPage), title: 'Estimer mon budget · Batimboa' },
  {
    path: '',
    canActivate: [signedIn],
    children: [
      { path: 'chantiers', loadComponent: () => import('./pages/chantiers').then((m) => m.Chantiers), title: 'Mes chantiers · Batimboa' },
      { path: 'chantiers/nouveau', loadComponent: () => import('./pages/nouveau').then((m) => m.Nouveau), title: 'Nouveau chantier · Batimboa' },
      { path: 'chantiers/:id', loadComponent: () => import('./pages/chantier').then((m) => m.ChantierPage), title: 'Chantier · Batimboa' },
      { path: 'chantiers/:id/photo', loadComponent: () => import('./pages/photo').then((m) => m.PhotoPage), title: 'Photo · Batimboa' },
      { path: 'chantiers/:id/abonnement', loadComponent: () => import('./pages/abonnement').then((m) => m.AbonnementPage), title: 'Abonnement · Batimboa' },
      { path: 'parrainage', loadComponent: () => import('./pages/parrainage').then((m) => m.ParrainagePage), title: 'Parrainage · Batimboa' },
      { path: 'chantiers/:id/inviter', loadComponent: () => import('./pages/inviter').then((m) => m.Inviter), title: 'Inviter le chef · Batimboa' },
      { path: 'rejoindre', loadComponent: () => import('./pages/rejoindre').then((m) => m.Rejoindre), title: 'Rejoindre un chantier · Batimboa' },
    ],
  },
  { path: '**', redirectTo: 'chantiers' },
];
