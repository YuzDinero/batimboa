import { Component, model } from '@angular/core';
import type { City, Finish } from '../core/api';

@Component({
  selector: 'bt-estimate-inputs',
  template: `
    <div class="field">
      <span class="lbl" id="l-surf">Surface habitable</span>
      <div class="seg" role="group" aria-labelledby="l-surf">
        @for (s of surfaces; track s) {
          <button type="button" [attr.aria-pressed]="surface() === s" (click)="surface.set(s)">{{ s }} m²</button>
        }
      </div>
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
  styles: `:host { display: flex; flex-direction: column; gap: 16px; } .lbl { font-size: 14px; font-weight: 600; color: var(--muted); }`,
})
export class EstimateInputs {
  readonly surface = model(120);
  readonly city = model<City>('yaounde');
  readonly finish = model<Finish>('std');
  readonly surfaces = [80, 120, 160, 200];
  readonly cities: Array<[City, string]> = [['douala', 'Douala'], ['yaounde', 'Yaoundé'], ['bafoussam', 'Bafoussam']];
  readonly finishes: Array<[Finish, string]> = [['eco', 'Économique'], ['std', 'Standard'], ['moy', 'Standing']];
}
