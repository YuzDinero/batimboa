import { Component, input } from '@angular/core';
import type { Estimate } from '../core/api';
import { eurRounded, mFcfa } from '../core/money';

@Component({
  selector: 'bt-estimate-view',
  template: `
    @if (estimate(); as e) {
      <div class="card total" aria-live="polite">
        <span class="muted">Coût total estimé</span>
        <strong>{{ eur(e.lowEurCents) }} à {{ eur(e.highEurCents) }}</strong>
        <span class="muted">{{ m(e.lowFcfa) }} à {{ m(e.highFcfa) }}</span>
      </div>
      <div class="list">
        @for (s of e.steps; track s.name) {
          <div class="row">
            <span><b>{{ s.name }}</b><small class="muted">{{ s.share }}&nbsp;% du total</small></span>
            <span class="amt">{{ eur(s.lowEurCents) }} à {{ eur(s.highEurCents) }}</span>
          </div>
        }
      </div>
      <p class="note">Moyennes publiées pour 2026, pas un devis. Main-d'œuvre répartie dans chaque étape. Prévois 15 à 20&nbsp;% de marge.</p>
    }
  `,
  styles: `
    .total { display: flex; flex-direction: column; gap: 2px; }
    .total strong { font-size: 24px; line-height: 30px; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 16px; min-height: 56px; }
    .row b { display: block; font-weight: 500; }
    .row small { display: block; font-size: 12px; }
    .amt { font-weight: 600; white-space: nowrap; font-size: 14px; }
    .note { font-size: 13px; color: var(--muted); }
  `,
})
export class EstimateView {
  readonly estimate = input<Estimate | null>(null);
  eur = eurRounded;
  m = mFcfa;
}
