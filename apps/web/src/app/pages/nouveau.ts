import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api, type City, type Estimate, type Finish } from '../core/api';
import { EstimateInputs } from '../ui/estimate-inputs';
import { EstimateView } from '../ui/estimate-view';
import { Topbar } from '../ui/topbar';

@Component({
  selector: 'bt-nouveau',
  imports: [Topbar, EstimateInputs, EstimateView, FormsModule],
  template: `
    <bt-topbar back="/chantiers" backLabel="Mes chantiers" />
    <main class="page">
      <h1>Nouveau chantier</h1>
      <div class="field">
        <label for="name">Nom du chantier</label>
        <input id="name" name="name" [(ngModel)]="name" maxlength="80" placeholder="Maison de Bastos" />
        <span class="hint">Visible par toi seul. Les experts voient seulement le numéro du projet.</span>
      </div>
      <bt-estimate-inputs [(surface)]="surface" [(city)]="city" [(finish)]="finish" />
      <bt-estimate-view [estimate]="estimate()" />
      <p class="muted small">On crée 7 étapes avec le milieu de chaque fourchette comme montant de départ. Tu pourras tout modifier avec le devis de ton chef.</p>
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
      <button class="btn" type="button" (click)="create()" [disabled]="busy()">{{ busy() ? 'Création…' : 'Créer le chantier' }}</button>
    </main>
  `,
  styles: `.small { font-size: 14px; }`,
})
export class Nouveau {
  private api = inject(Api);
  private router = inject(Router);
  name = '';
  readonly surface = signal(120);
  readonly city = signal<City>('yaounde');
  readonly finish = signal<Finish>('std');
  readonly estimate = signal<Estimate | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');

  constructor() {
    effect(() => {
      const [s, c, f] = [this.surface(), this.city(), this.finish()];
      this.api.estimate(s, c, f).then((e) => this.estimate.set(e), () => this.estimate.set(null));
    });
  }

  async create() {
    if (!this.name.trim()) return this.error.set('Donne un nom à ton chantier.');
    this.busy.set(true);
    this.error.set('');
    try {
      const { id } = await this.api.createProject({ name: this.name.trim(), city: this.city(), surfaceM2: this.surface(), finish: this.finish() });
      await this.router.navigate(['/chantiers', id]);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
