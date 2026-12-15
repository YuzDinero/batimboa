import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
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
      <bt-estimate-inputs #inputs />
      <bt-estimate-view [params]="inputs.params()" />
      @if (inputs.params(); as params) {
        <a class="btn" routerLink="/chantiers/nouveau" [queryParams]="params">Créer mon chantier avec ce budget</a>
      }
    </main>
  `,
})
export class BudgetPage {}
