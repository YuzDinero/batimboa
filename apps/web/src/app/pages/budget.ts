import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, type City, type Estimate, type Finish } from '../core/api';
import { EstimateInputs } from '../ui/estimate-inputs';
import { EstimateView } from '../ui/estimate-view';
import { Topbar } from '../ui/topbar';

@Component({
  selector: 'bt-budget',
  imports: [Topbar, EstimateInputs, EstimateView, RouterLink],
  template: `
    <bt-topbar />
    <main class="page">
      <h1>Estimer mon budget</h1>
      <p class="muted">Une idée des coûts au Cameroun, avant même de parler à un chef de chantier.</p>
      <bt-estimate-inputs [(surface)]="surface" [(city)]="city" [(finish)]="finish" />
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
      <bt-estimate-view [estimate]="estimate()" />
      <a class="btn" routerLink="/chantiers/nouveau">Créer mon chantier avec ce budget</a>
    </main>
  `,
})
export class BudgetPage {
  private api = inject(Api);
  readonly surface = signal(120);
  readonly city = signal<City>('yaounde');
  readonly finish = signal<Finish>('std');
  readonly estimate = signal<Estimate | null>(null);
  readonly error = signal('');

  constructor() {
    effect(() => {
      const [s, c, f] = [this.surface(), this.city(), this.finish()];
      this.api.estimate(s, c, f).then(
        (e) => { this.estimate.set(e); this.error.set(''); },
        (e) => this.error.set(e.message),
      );
    });
  }
}
