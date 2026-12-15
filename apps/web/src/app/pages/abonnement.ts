import { Component, computed, inject, input, signal } from '@angular/core';
import { Api, type Billing, type Interval, type Plan, type PlanId } from '../core/api';
import { eurExact as eur } from '../core/money';
import { Topbar } from '../ui/topbar';

/** Plans of one project. Payment itself happens on Stripe's page: Batimboa never sees the card. */
@Component({
  selector: 'bt-abonnement',
  imports: [Topbar],
  template: `
    <bt-topbar [back]="'/chantiers/' + id()" backLabel="Chantier" />
    <main class="page">
      <div>
        <h1>Abonnement</h1>
        <p class="muted">Une formule par chantier suivi. Ton chef de chantier est inclus : il ne paie rien.</p>
      </div>
      @if (paid() && !billing()?.plan) {
        <div class="banner ok" role="status">Paiement reçu. Ta formule s'active dans quelques secondes…</div>
      }
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }

      @if (billing(); as b) {
        @if (current(); as c) {
          <div class="card current">
            <span class="muted">Ta formule actuelle</span>
            <strong>{{ c.name }} · {{ money(b.interval === 'year' ? c.yearCents : c.monthCents) }} {{ b.interval === 'year' ? 'par an' : 'par mois' }}</strong>
            @if (b.currentPeriodEnd) {
              <span class="muted small">{{ b.cancelAtPeriodEnd ? 'S’arrête le ' : 'Prochain prélèvement le ' }}{{ date(b.currentPeriodEnd) }}.</span>
            }
            @if (b.status === 'past_due') {
              <span class="banner warn">Le dernier paiement a échoué. Mets à jour ta carte pour garder ton suivi.</span>
            }
            <button class="btn" type="button" (click)="portal()" [disabled]="busy()">Changer de formule, de carte ou arrêter</button>
            <span class="muted small">Tes factures sont aussi sur cette page.</span>
          </div>
        } @else {
          <div class="seg" role="group" aria-label="Rythme de paiement">
            <button type="button" [attr.aria-pressed]="interval() === 'month'" (click)="interval.set('month')">Mensuel</button>
            <button type="button" [attr.aria-pressed]="interval() === 'year'" (click)="interval.set('year')">Annuel, 2 mois offerts</button>
          </div>
          <div class="plans" role="radiogroup" aria-label="Formules">
            @for (p of plans(); track p.id) {
              <button type="button" role="radio" class="plan" [attr.aria-checked]="chosen() === p.id" [class.on]="chosen() === p.id" (click)="chosen.set(p.id)">
                <span class="top">
                  <span class="radio" aria-hidden="true"></span>
                  <span class="name"><b>{{ p.name }}</b><small class="muted">{{ p.tagline }}</small></span>
                  <span class="price"><b>{{ money(interval() === 'year' ? p.yearCents : p.monthCents) }}</b><small class="muted">{{ interval() === 'year' ? 'par an' : 'par mois' }}</small></span>
                </span>
                @if (chosen() === p.id) {
                  <ul>@for (f of p.features; track f) { <li>{{ f }}</li> }</ul>
                }
              </button>
            }
          </div>
          <button class="btn" type="button" (click)="pay()" [disabled]="busy() || !b.paymentsEnabled">
            {{ b.paymentsEnabled ? 'Continuer vers le paiement sécurisé' : 'Paiement bientôt disponible' }}
          </button>
          <p class="muted small">Paiement par carte sur Stripe. Ton code de parrainage, s'il y en a un, est déduit automatiquement.</p>
        }
        <p class="guarantee muted small">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>
          Remboursé sous 14 jours si Batimboa ne te sert pas. Tu peux arrêter à tout moment, en un clic.
        </p>
      } @else if (!error()) {
        <p class="muted" role="status">Chargement…</p>
      }
    </main>
  `,
  styles: `
    .current { display: flex; flex-direction: column; gap: 8px; }
    .current strong { font-size: 20px; line-height: 28px; }
    .plans { display: flex; flex-direction: column; gap: 12px; }
    .plan { text-align: left; background: #fff; border: 1px solid var(--line); border-radius: var(--r); padding: 16px; display: flex; flex-direction: column; gap: 12px; color: var(--ink); font: inherit; cursor: pointer; }
    .plan.on { border: 2px solid var(--blue); padding: 15px; }
    .top { display: flex; align-items: center; gap: 12px; }
    .radio { width: 20px; height: 20px; border-radius: 999px; border: 2px solid #7c869e; box-sizing: border-box; flex-shrink: 0; }
    .plan.on .radio { border: 6px solid var(--blue); }
    .name, .price { display: flex; flex-direction: column; gap: 2px; }
    .name { flex: 1; }
    .name b { font-size: 16px; }
    .price { align-items: flex-end; }
    .price b { font-size: 18px; }
    small { font-size: 12px; }
    ul { margin: 0; padding: 12px 0 0 18px; border-top: 1px solid var(--line); font-size: 14px; line-height: 24px; }
    .small { font-size: 13px; }
    .guarantee { display: flex; gap: 8px; align-items: flex-start; }
    .guarantee svg { flex-shrink: 0; margin-top: 2px; }
  `,
})
export class AbonnementPage {
  private api = inject(Api);
  readonly id = input.required<string>();
  readonly paye = input<string>();
  readonly plans = signal<Plan[]>([]);
  readonly billing = signal<Billing | null>(null);
  readonly interval = signal<Interval>('month');
  readonly chosen = signal<PlanId>('ser');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly money = eur;
  readonly paid = computed(() => this.paye() === '1');
  readonly current = computed(() => this.plans().find((p) => p.id === this.billing()?.plan) ?? null);

  async ngOnInit() {
    try {
      const [plans, billing] = await Promise.all([this.api.plans(), this.api.billing(this.id())]);
      this.plans.set(plans);
      this.billing.set(billing);
      // Stripe redirects back before its webhook arrives: poll briefly.
      for (let i = 0; i < 10 && this.paid() && !this.billing()?.plan; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        this.billing.set(await this.api.billing(this.id()));
      }
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  private async go(fn: () => Promise<{ url: string }>) {
    this.busy.set(true);
    this.error.set('');
    try {
      location.assign((await fn()).url);
    } catch (e) {
      this.error.set((e as Error).message);
      this.busy.set(false);
    }
  }

  pay() { return this.go(() => this.api.checkout(this.id(), this.chosen(), this.interval())); }
  portal() { return this.go(() => this.api.portal(this.id())); }
  date(iso: string) { return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); }
}
