import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, type Issue, type IssueKind, type Project } from '../core/api';
import { monthLabel } from '../core/money';
import { MonthField } from './month-field';

const KIND_LABEL: Record<IssueKind, string> = { retard: 'Retard', malfacon: 'Travail mal fait', autre: 'Autre problème' };

/** Problems raised by the owner and answered in writing by the chef. A defect blocks the step's validation. */
@Component({
  selector: 'bt-issues',
  imports: [FormsModule, MonthField],
  template: `
    @if (issues().length || project().role === 'owner') { <h2>Problèmes signalés</h2> }
    @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }

    @for (i of issues(); track i.id) {
      <article class="card issue" [class.closed]="i.status === 'resolved'">
        <div class="head">
          <b>{{ kind[i.kind] }} · {{ stepName(i.stepId) }}</b>
          <span class="pill" [class.ok]="i.status === 'resolved'" [class.warn]="i.status === 'open'" [class.todo]="i.status === 'answered'">{{ statusLabel(i) }}</span>
        </div>
        <p>{{ i.description }}</p>
        <small class="muted">Signalé le {{ date(i.createdAt) }}</small>
        @if (i.answer) {
          <div class="answer">
            <small class="muted">Réponse du chef, le {{ date(i.answeredAt!) }}</small>
            <p>{{ i.answer }}</p>
            @if (i.newDate) { <small>Nouvelle date prévue : <b>{{ month(i.newDate) }}</b></small> }
          </div>
        }
        @if (project().role === 'chef' && i.status !== 'resolved') {
          @if (answering() === i.id) {
            <form class="form" (ngSubmit)="month.valid() && answer(i)">
              <div class="field">
                <label [for]="'ans-' + i.id">Ta réponse</label>
                <textarea [id]="'ans-' + i.id" name="ans" rows="3" maxlength="1000" [(ngModel)]="answerText" required
                  [attr.aria-describedby]="'ans-hint-' + i.id" placeholder="Je reprends le mur lundi et j’envoie une photo."></textarea>
                <span class="hint" [id]="'ans-hint-' + i.id">Explique la suite en 5 à 1 000 caractères.</span>
              </div>
              <bt-month-field #month [fieldId]="'nd-' + i.id" label="Nouveau mois de fin" [(value)]="answerMonth" />
              <div class="row2">
                <button class="btn secondary" type="button" (click)="answering.set(null)">Annuler</button>
                <button class="btn" type="submit" [disabled]="busy() || answerText.trim().length < 5 || !month.valid()">Envoyer</button>
              </div>
            </form>
          } @else {
            <button class="btn" type="button" (click)="startAnswer(i)">{{ i.answer ? 'Modifier ma réponse' : 'Répondre' }}</button>
          }
        }
        @if (project().role === 'owner' && i.status !== 'resolved') {
          <button class="btn secondary" type="button" (click)="resolve(i)" [disabled]="busy()">C'est réglé</button>
        }
      </article>
    }

    @if (project().role === 'owner') {
      @if (creating()) {
        <form class="card form" (ngSubmit)="create()">
          <div class="field">
            <span class="label" id="kind-l">Quel problème ?</span>
            <div class="seg" role="group" aria-labelledby="kind-l">
              @for (k of kinds; track k) {
                <button type="button" [attr.aria-pressed]="newKind() === k" (click)="newKind.set(k)">{{ kind[k] }}</button>
              }
            </div>
          </div>
          <div class="field">
            <label for="is-step">Étape</label>
            <select id="is-step" name="step" [(ngModel)]="newStep">
              @for (s of project().steps; track s.id) { <option [value]="s.id">{{ s.position }}. {{ s.name }}</option> }
            </select>
          </div>
          <div class="field">
            <label for="is-desc">Ce que tu constates</label>
            <textarea id="is-desc" name="desc" rows="3" maxlength="1000" [(ngModel)]="newText" required
              aria-describedby="is-desc-hint" placeholder="Fissure sur le mur nord, visible sur la photo du 12 mars."></textarea>
            <span class="hint" id="is-desc-hint">Décris le problème en 5 à 1 000 caractères.</span>
          </div>
          @if (newKind() === 'malfacon') {
            <p class="banner warn">Tant que la malfaçon n'est pas réglée, tu ne peux pas valider cette étape. Ton argent reste chez toi.</p>
          }
          <p class="muted small">Le chef doit répondre par écrit. Tout reste dans le dossier du chantier.</p>
          <div class="row2">
            <button class="btn secondary" type="button" (click)="creating.set(false)">Annuler</button>
            <button class="btn" type="submit" [disabled]="busy() || newText.trim().length < 5">Envoyer au chef</button>
          </div>
        </form>
      } @else {
        <button class="btn secondary" type="button" (click)="open('autre', '')">Signaler un problème</button>
      }
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; }
    h2 { margin: 8px 0 0; }
    .issue { display: flex; flex-direction: column; gap: 6px; }
    .issue.closed { opacity: .7; }
    .issue p { margin: 0; }
    .head { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
    .answer { border-left: 3px solid var(--blue); padding: 4px 0 4px 12px; display: flex; flex-direction: column; gap: 4px; }
    .form { display: flex; flex-direction: column; gap: 12px; }
    .label { font-size: 14px; font-weight: 600; }
    textarea, select { font: inherit; border: 1px solid var(--line-strong); border-radius: var(--r); padding: 10px 12px; background: #fff; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .small { font-size: 13px; }
  `,
})
export class IssuesPanel {
  private api = inject(Api);
  readonly project = input.required<Project>();
  readonly changed = output<Issue[]>();

  readonly issues = signal<Issue[]>([]);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly creating = signal(false);
  readonly answering = signal<string | null>(null);
  readonly newKind = signal<IssueKind>('autre');
  readonly kinds: IssueKind[] = ['retard', 'malfacon', 'autre'];
  readonly kind = KIND_LABEL;
  readonly month = monthLabel;
  newStep = '';
  newText = '';
  answerText = '';
  answerMonth = '';

  readonly openCount = computed(() => this.issues().filter((i) => i.status !== 'resolved').length);

  constructor() {
    effect(() => {
      this.project();
      untracked(() => void this.load());
    });
  }

  /** Opens the form, prefilled; the page uses it for the "no photo for N days" alert. */
  open(kind: IssueKind, text: string) {
    this.newKind.set(kind);
    this.newText = text;
    this.newStep = this.project().currentStepId ?? this.project().steps[0]?.id ?? '';
    this.creating.set(true);
  }

  async load() {
    try {
      this.issues.set(await this.api.issues(this.project().id));
      this.changed.emit(this.issues());
      this.error.set('');
    } catch (e) {
      if ((e as { status?: number }).status !== 0) this.error.set((e as Error).message);
    }
  }

  private async run(fn: () => Promise<unknown>) {
    this.busy.set(true);
    try {
      await fn();
      await this.load();
      return true;
    } catch (e) {
      this.error.set((e as Error).message);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async create() {
    const ok = await this.run(() => this.api.createIssue(this.project().id, { stepId: this.newStep, kind: this.newKind(), description: this.newText.trim() }));
    if (ok) { this.creating.set(false); this.newText = ''; }
  }

  startAnswer(i: Issue) {
    this.answerText = i.answer ?? '';
    this.answerMonth = i.newDate ?? '';
    this.answering.set(i.id);
  }

  async answer(i: Issue) {
    const ok = await this.run(() => this.api.answerIssue(this.project().id, i.id, { answer: this.answerText.trim(), newDate: this.answerMonth || null }));
    if (ok) this.answering.set(null);
  }

  resolve(i: Issue) { return this.run(() => this.api.resolveIssue(this.project().id, i.id)); }

  stepName(id: string) { return this.project().steps.find((s) => s.id === id)?.name ?? 'Étape'; }
  date(iso: string) { return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); }
  statusLabel(i: Issue) {
    if (i.status === 'resolved') return 'Réglé';
    if (i.status === 'answered') return this.project().role === 'owner' ? 'Le chef a répondu' : 'Répondu';
    return this.project().role === 'owner' ? 'Attend la réponse du chef' : 'À toi de répondre';
  }
}
