import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, type ProjectSummary } from '../core/api';
import { CITY_LABEL } from '../core/money';
import { Session } from '../core/session';
import { Topbar } from '../ui/topbar';

@Component({
  selector: 'bt-chantiers',
  imports: [Topbar, RouterLink],
  template: `
    <bt-topbar />
    <main class="page">
      <div>
        <h1>Bonjour {{ session.user()?.displayName }}</h1>
        <p class="muted">Tes chantiers, en privé.</p>
      </div>
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
      @if (projects(); as list) {
        @if (list.length) {
          <nav class="list" aria-label="Mes chantiers">
            @for (p of list; track p.id) {
              <a class="row" [routerLink]="['/chantiers', p.id]">
                <span><b>{{ p.name }}</b><small class="muted">Projet <span class="mono">#{{ p.code }}</span> · {{ city[p.city] }}</small></span>
                <span class="pill" [class.todo]="p.role === 'owner'" [class.ok]="p.role === 'chef'">{{ p.role === 'owner' ? 'Propriétaire' : 'Chef de chantier' }}</span>
              </a>
            }
          </nav>
        } @else {
          <div class="card empty">
            <h2>Aucun chantier pour l'instant</h2>
            <p class="muted">Crée ton premier chantier : Batimboa te propose les étapes et un budget de départ pour ta ville.</p>
          </div>
        }
      } @else if (!error()) {
        <p class="muted" role="status">Chargement…</p>
      }
      <a class="btn" routerLink="/chantiers/nouveau">Créer un chantier</a>
      <a class="btn secondary" routerLink="/rejoindre">J'ai reçu un code de chef de chantier</a>
      <a class="card promo" routerLink="/parrainage">
        <b>Un proche construit aussi au pays ?</b>
        <span class="muted">Parraine-le : 5 € de réduction pour toi et pour lui.</span>
      </a>
      <a class="btn link" routerLink="/budget">Estimer un budget</a>
    </main>
  `,
  styles: `
    .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 16px; min-height: 64px; color: var(--ink); text-decoration: none; }
    .row:hover { background: #fafbfc; }
    .row b { display: block; font-weight: 600; }
    .row small { font-size: 13px; }
    .promo { display: flex; flex-direction: column; gap: 4px; color: var(--ink); text-decoration: none; font-size: 14px; }
    .promo:hover { border-color: var(--blue); }
    .empty { display: flex; flex-direction: column; gap: 6px; }
  `,
})
export class Chantiers {
  private api = inject(Api);
  readonly session = inject(Session);
  readonly projects = signal<ProjectSummary[] | null>(null);
  readonly error = signal('');
  readonly city = CITY_LABEL;

  constructor() {
    this.api.projects().then((p) => this.projects.set(p), (e) => this.error.set(e.message));
  }
}
