import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import type { City, Finish, Project } from '../core/api';

export type EstimateParams = Pick<Project, 'surfaceM2' | 'city' | 'finish'>;

@Component({
  selector: 'bt-estimate-inputs',
  imports: [FormsModule],
  template: `
    <div class="field">
      <label for="surface">Surface à construire (m²)</label>
      <input id="surface" type="number" inputmode="numeric" min="10" max="5000" step="1" required
        placeholder="Ex. 89" [(ngModel)]="surface" [attr.aria-invalid]="!params()"
        aria-describedby="surface-format surface-hint" />
      <span class="hint" id="surface-format" aria-live="polite">
        {{ params() ? '' : 'Surface invalide. ' }}Entre un nombre entier de 10 à 5 000, par exemple <b>89</b> pour 89 m².
      </span>
      <div class="seg" role="group" aria-label="Surfaces proposées">
        @for (s of surfaces; track s) {
          <button type="button" [attr.aria-pressed]="surface() === s" (click)="surface.set(s)">{{ s }} m²</button>
        }
      </div>
      <span class="hint" id="surface-hint">Indique la surface habitable prévue. Si tu saisis la taille du terrain, le calcul suppose une maison de même surface.</span>
    </div>
    <div class="field">
      <span class="lbl" id="l-city">Ville</span>
      <div class="seg" role="group" aria-labelledby="l-city">
        @for (c of cities; track c[0]) {
          <button type="button" [attr.aria-pressed]="city() === c[0]" (click)="city.set(c[0])">{{ c[1] }}</button>
        }
      </div>
    </div>
    <div class="field">
      <span class="lbl" id="l-fin">Finition</span>
      <div class="seg" role="group" aria-labelledby="l-fin">
        @for (f of finishes; track f[0]) {
          <button type="button" [attr.aria-pressed]="finish() === f[0]" (click)="finish.set(f[0])">{{ f[1] }}</button>
        }
      </div>
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 16px; }
    .lbl, label { font-size: 14px; font-weight: 600; color: var(--muted); }
  `,
})
export class EstimateInputs {
  readonly surfaces = [80, 120, 160, 200];
  readonly cities: Array<[City, string]> = [['douala', 'Douala'], ['yaounde', 'Yaoundé'], ['bafoussam', 'Bafoussam']];
  readonly finishes: Array<[Finish, string]> = [['eco', 'Économique'], ['std', 'Standard'], ['moy', 'Standing']];

  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  readonly surface = signal<number | null>(Number(this.query.get('surfaceM2') ?? 120));
  readonly city = signal<City>(this.cities.find(([id]) => id === this.query.get('city'))?.[0] ?? 'yaounde');
  readonly finish = signal<Finish>(this.finishes.find(([id]) => id === this.query.get('finish'))?.[0] ?? 'std');

  readonly params = computed<EstimateParams | undefined>(() => {
    const surfaceM2 = this.surface();
    if (surfaceM2 === null || !Number.isInteger(surfaceM2) || surfaceM2 < 10 || surfaceM2 > 5000) return undefined;
    return { surfaceM2, city: this.city(), finish: this.finish() };
  });
}
