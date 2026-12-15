import { Component, computed, input, model, signal } from '@angular/core';

/** Some browsers provide a month picker, others render a plain text field. */
@Component({
  selector: 'bt-month-field',
  template: `
    <div class="field">
      <label [for]="fieldId()">{{ label() }} (facultatif)</label>
      <input #field type="month" [id]="fieldId()" placeholder="2027-03" [value]="value()"
        (input)="value.set(field.value); incomplete.set(field.validity.badInput)"
        [attr.aria-describedby]="fieldId() + '-hint'" [attr.aria-invalid]="!valid()" />
      <span class="hint" [id]="fieldId() + '-hint'" aria-live="polite">
        @if (field.type === 'month') {
          {{ valid() ? 'Choisis le mois et l’année, par exemple mars 2027.' : 'Complète le mois et l’année ou efface la date.' }}
        } @else {
          {{ valid() ? '' : 'Mois invalide. ' }}Utilise le format AAAA-MM, par exemple <b>2027-03</b> pour mars 2027.
        }
      </span>
    </div>
  `,
})
export class MonthField {
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly value = model('');
  readonly incomplete = signal(false);
  readonly valid = computed(() => !this.incomplete() && (!this.value() || /^\d{4}-(0[1-9]|1[0-2])$/.test(this.value())));
}
