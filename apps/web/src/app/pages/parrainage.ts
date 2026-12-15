import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, type Referral } from '../core/api';
import { eurExact as eur } from '../core/money';
import { Topbar } from '../ui/topbar';

/** One level only: 5 € for you, 5 € for the person you bring, at their first payment. */
@Component({
  selector: 'bt-parrainage',
  imports: [Topbar, FormsModule],
  template: `
    <bt-topbar back="/chantiers" backLabel="Mes chantiers" />
    <main class="page">
      <div>
        <h1>Parrainage</h1>
        <p class="muted">Un proche construit aussi au pays ? Quand il prend sa première formule, vous recevez chacun 5 € de réduction.</p>
      </div>
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
      @if (ok()) { <div class="banner ok" role="status">{{ ok() }}</div> }

      @if (data(); as r) {
        <div class="card code">
          <span class="muted">Ton code</span>
          <strong class="mono">{{ r.code }}</strong>
          <div class="row2">
            <a class="btn" [href]="whatsapp(r)" target="_blank" rel="noopener">Partager sur WhatsApp</a>
            <button class="btn secondary" type="button" (click)="copy(r)">{{ copied() ? 'Lien copié' : 'Copier le lien' }}</button>
          </div>
        </div>
        <div class="stats">
          <div class="card"><span class="muted">Proches parrainés</span><strong>{{ r.rewards }}</strong></div>
          <div class="card"><span class="muted">Réductions gagnées</span><strong>{{ money(r.earnedCents) }}</strong></div>
        </div>
        <p class="muted small">La réduction est déduite de ta prochaine facture. Pas de parrainage en cascade : seuls toi et ton proche êtes récompensés.</p>

        @if (r.canApply) {
          <form class="card form" (ngSubmit)="apply()">
            <div class="field">
              <label for="ref">Quelqu'un t'a parrainé ? Entre son code</label>
              <input id="ref" name="ref" class="mono" autocomplete="off" autocapitalize="characters" maxlength="20" [(ngModel)]="code" placeholder="AWA-7K2Q" />
              <span class="hint">À faire avant ton premier paiement.</span>
            </div>
            <button class="btn secondary" type="submit" [disabled]="busy() || code.trim().length < 4">Valider le code</button>
          </form>
        } @else if (r.hasReferrer) {
          <p class="muted small">Ton code de parrain est bien enregistré.</p>
        }
      } @else if (!error()) {
        <p class="muted" role="status">Chargement…</p>
      }
    </main>
  `,
  styles: `
    .code { display: flex; flex-direction: column; gap: 10px; }
    .code strong { font-size: 26px; letter-spacing: 1px; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .stats .card { display: flex; flex-direction: column; font-size: 14px; }
    .stats strong { font-size: 20px; line-height: 28px; }
    .form { display: flex; flex-direction: column; gap: 12px; }
    .small { font-size: 13px; }
  `,
})
export class ParrainagePage {
  private api = inject(Api);
  readonly data = signal<Referral | null>(null);
  readonly error = signal('');
  readonly ok = signal('');
  readonly busy = signal(false);
  readonly copied = signal(false);
  readonly money = eur;
  code = '';

  ngOnInit() { this.load(); }

  async load() {
    try {
      this.data.set(await this.api.referral());
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  whatsapp(r: Referral) {
    const text = `Je suis mon chantier au pays avec Batimboa : photos vérifiées, étapes validées avant de payer. Avec mon code ${r.code}, on a chacun 5 € de réduction : ${r.link}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  async copy(r: Referral) {
    await navigator.clipboard?.writeText(r.link).catch(() => undefined);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2500);
  }

  async apply() {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.applyReferral(this.code.trim());
      this.ok.set('Code enregistré : 5 € de réduction sur ton premier paiement.');
      this.code = '';
      await this.load();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
