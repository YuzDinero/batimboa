import { Component, inject, input, resource } from '@angular/core';
import { Api } from '../core/api';
import { eurRounded, mFcfa } from '../core/money';
import type { EstimateParams } from './estimate-inputs';

@Component({
  selector: 'bt-estimate-view',
  template: `
    @if (estimate.error(); as error) {
      <div class="banner err" role="alert">{{ error.message }}</div>
    } @else if (estimate.isLoading()) {
      <p class="muted" role="status">Calcul du budget…</p>
    } @else if (estimate.value(); as e) {
      <div class="card total" aria-live="polite">
        <span class="muted">Budget estimé pour {{ params()?.surfaceM2 }} m²</span>
        <strong>Environ {{ eur(e.lowEurCents) }} à {{ eur(e.highEurCents) }}</strong>
        <span class="muted">Soit environ {{ m(e.lowFcfa) }} à {{ m(e.highFcfa) }}</span>
      </div>
      <h2>Budget indicatif par étape</h2>
      <div class="list">
        @for (s of e.steps; track s.name) {
          <div class="row">
            <span><b>{{ s.name }}</b><small class="muted">Environ {{ s.share }}&nbsp;% du total</small></span>
            <span class="amt">{{ eur(s.lowEurCents) }} à {{ eur(s.highEurCents) }}</span>
          </div>
        }
      </div>
      <p class="note">Ces montants sont approximatifs et incluent la main-d’œuvre. Confirme les prix avec un devis et prévois environ 15 à 20&nbsp;% de marge.</p>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; }
    :host:empty { display: none; }
    .total { display: flex; flex-direction: column; gap: 2px; text-wrap: balance; }
    .total strong { font-size: clamp(20px, 5.5vw, 24px); line-height: 1.25; }
    .row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 12px; padding: 12px 16px; min-height: 56px; }
    .row > span:first-child { flex: 1 1 130px; }
    .row b { display: block; font-weight: 500; }
    .row small { display: block; font-size: 12px; }
    .amt { font-weight: 600; white-space: nowrap; font-size: 14px; }
    .note { font-size: 13px; color: var(--muted); }
  `,
})
export class EstimateView {
  private readonly api = inject(Api);
  readonly params = input.required<EstimateParams | undefined>();
  readonly estimate = resource({
    params: this.params,
    loader: ({ params }) => this.api.estimate(params.surfaceM2, params.city, params.finish),
  });
  eur = eurRounded;
  m = mFcfa;
}
