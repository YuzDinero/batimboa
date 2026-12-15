import { Component, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api } from '../core/api';
import { DocumentsPanel } from '../ui/documents-panel';
import { EstimateInputs, type EstimateParams } from '../ui/estimate-inputs';
import { EstimateView } from '../ui/estimate-view';
import { Topbar } from '../ui/topbar';

@Component({
  selector: 'bt-nouveau',
  imports: [Topbar, EstimateInputs, EstimateView, FormsModule, DocumentsPanel],
  template: `
    <bt-topbar back="/chantiers" backLabel="Mes chantiers" />
    <main class="page">
      <h1>Nouveau chantier</h1>
      <div class="field">
        <label for="name">Nom du chantier</label>
        <input id="name" name="name" [(ngModel)]="name" maxlength="80" placeholder="Maison de Bastos" required aria-describedby="name-hint" />
        <span class="hint" id="name-hint">Choisis un nom de 80 caractères maximum. Ton chef de chantier pourra le voir.</span>
      </div>
      <bt-estimate-inputs #inputs />
      <bt-estimate-view [params]="inputs.params()" />
      <p class="muted small">Le budget de départ reprend le milieu de chaque fourchette. Tu pourras ajuster les 7 montants avec le devis de ton chef de chantier.</p>
      <bt-documents [disabled]="busy()" />
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
      <button class="btn" type="button" (click)="create(inputs.params())" [disabled]="busy() || !inputs.params()">{{ busy() ? 'Création…' : 'Créer le chantier' }}</button>
    </main>
  `,
  styles: `.small { font-size: 14px; }`,
})
export class Nouveau {
  private api = inject(Api);
  private router = inject(Router);
  private readonly documents = viewChild.required(DocumentsPanel);
  name = '';
  readonly busy = signal(false);
  readonly error = signal('');

  async create(params: EstimateParams | undefined) {
    if (!params || this.busy()) return;
    if (!this.name.trim()) return this.error.set('Donne un nom à ton chantier.');
    this.busy.set(true);
    this.error.set('');
    try {
      const { id } = await this.api.createProject({ name: this.name.trim(), ...params });
      const uploaded = await this.documents().uploadPending(id);
      await this.router.navigate(['/chantiers', id], { state: { documentUploadFailed: !uploaded } });
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
