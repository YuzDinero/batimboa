import { Component, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { IssuesPanel } from '../ui/issues-panel';
import { DocumentsPanel } from '../ui/documents-panel';
import { MonthField } from '../ui/month-field';
import { Outbox } from '../core/outbox';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, type Billing, type Issue, type Project, type Proof, type Step } from '../core/api';
import { ProofsPanel } from '../ui/proofs-panel';
import { CITY_LABEL, eur, monthLabel, thisMonth } from '../core/money';
import { Topbar } from '../ui/topbar';

const SILENT_ALERT_DAYS = 10;

@Component({
  selector: 'bt-chantier',
  imports: [Topbar, RouterLink, FormsModule, ProofsPanel, IssuesPanel, DocumentsPanel, MonthField],
  template: `
    <bt-topbar back="/chantiers" backLabel="Mes chantiers" />
    <main class="page">
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
      @if (photoSaved()) { <div class="banner ok" role="status">Photo signée et enregistrée. Elle part dès qu'il y a du réseau.</div> }
      @if (project(); as p) {
        <div>
          <h1>{{ p.name }}</h1>
          <p class="muted">Projet <span class="mono">#{{ p.code }}</span> · {{ city[p.city] }} · {{ p.surfaceM2 }} m² · {{ done() }} sur {{ p.steps.length }} étapes validées</p>
        </div>

        <div class="ruler" aria-hidden="true">
          @for (s of p.steps; track s.id) {
            <span [class.d]="s.status === 'validated'" [class.c]="s.id === p.currentStepId"></span>
          }
        </div>

        @if (silentDays() >= alertDays) {
          <div class="banner warn alert" role="status">
            <span><b>Aucune photo depuis {{ silentDays() }} jours.</b>
              {{ p.role === 'owner' ? 'Un chantier qui ne montre rien a souvent un problème. Demande une explication écrite au chef.' : 'Le propriétaire est alerté. Envoie une photo de l’avancement, même petit.' }}</span>
            @if (p.role === 'owner') {
              <button class="btn" type="button" (click)="askExplanation()">Demander une explication</button>
            }
          </div>
        }

        @if (p.role === 'owner') {
          <div class="stats">
            <div class="card"><span class="muted">Validé</span><strong>{{ money(paid()) }}</strong></div>
            <div class="card"><span class="muted">Budget prévu</span><strong>{{ money(total()) }}</strong></div>
          </div>
          <bt-documents [projectId]="p.id" [uploadFailed]="documentUploadFailed" />
        }

        @if (justValidated(); as s) {
          <div class="banner ok undo" role="status">
            <span><b>Étape validée.</b> Tu peux maintenant envoyer {{ money(s.amountCents) }} avec ton service de transfert habituel.</span>
            <button class="btn link" type="button" (click)="act(s, 'reopen')">Annuler</button>
          </div>
        }

        <h2>Les étapes</h2>
        <ol class="timeline">
          @for (s of p.steps; track s.id; let last = $last) {
            <li [class.active]="s.id === p.currentStepId">
              <span class="dot" [class.done]="s.status === 'validated'" [class.cur]="s.id === p.currentStepId" aria-hidden="true">
                @if (s.status === 'validated') {
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>
                } @else { {{ s.position }} }
              </span>
              @if (!last) { <span class="line" [class.done]="s.status === 'validated'" aria-hidden="true"></span> }
              <div class="body">
                <div class="head"><b>{{ s.name }}</b><span class="amt">{{ money(s.amountCents) }}</span></div>
                <span class="meta" [class.ok]="s.status === 'validated'" [class.warn]="s.status === 'submitted' || isLate(s)">{{ meta(s) }}</span>

                @if (editing() === s.id) {
                  <form class="edit" (ngSubmit)="month.valid() && saveEdit(s)">
                    <div class="field">
                      <label [for]="'amt-' + s.id">Montant (€)</label>
                      <input [id]="'amt-' + s.id" name="amt" type="number" inputmode="numeric" min="0" max="1000000"
                        step="1" required [(ngModel)]="editAmount" placeholder="3500"
                        [attr.aria-describedby]="'amt-hint-' + s.id" [attr.aria-invalid]="!amountValid()" />
                      <span class="hint" [id]="'amt-hint-' + s.id" aria-live="polite">
                        {{ amountValid() ? '' : 'Montant invalide. ' }}De 0 à 1 000 000 € en euros entiers.
                        Pour 3 500 €, écris <b>3500</b> sans espace ni symbole.
                      </span>
                    </div>
                    <bt-month-field #month [fieldId]="'mon-' + s.id" label="Mois prévu" [(value)]="editMonth" />
                    <div class="row2">
                      <button class="btn secondary" type="button" (click)="editing.set(null)">Annuler</button>
                      <button class="btn" type="submit" [disabled]="busy() || !amountValid() || !month.valid()">Enregistrer</button>
                    </div>
                  </form>
                } @else {
                  @if (p.role === 'owner' && s.status === 'submitted') {
                    @if (hasDefect(s.id)) {
                      <span class="meta warn">Malfaçon signalée : valide quand elle est réglée.</span>
                    } @else {
                      <button class="btn" type="button" (click)="confirming.set(s)">Vérifier et valider</button>
                    }
                  }
                  @if (p.role === 'chef' && s.id === p.currentStepId && s.status === 'todo') {
                    @if (hasProof(s.id)) {
                      <button class="btn" type="button" (click)="act(s, 'submit')" [disabled]="busy()">J'ai terminé cette étape</button>
                    } @else {
                      <span class="meta">Ajoute au moins une photo de l'étape pour pouvoir la déclarer terminée.</span>
                    }
                  }
                  @if (p.role === 'owner' && s.status !== 'validated') {
                    <button class="btn link" type="button" (click)="startEdit(s)">Modifier le montant ou la date</button>
                  }
                }
              </div>
            </li>
          }
        </ol>

        <bt-proofs [project]="p" (loadedProofs)="proofs.set($event)" (changed)="reload()" />
        <bt-issues [project]="p" (changed)="issues.set($event)" />

        <h2>Chef de chantier</h2>
        @if (chefs().length) {
          <div class="list">
            @for (m of chefs(); track m.userId) {
              <div class="member">
                <span><b>{{ m.displayName }}</b><small class="muted">Rattaché au chantier</small></span>
                @if (p.role === 'owner') {
                  <button class="btn link danger" type="button" (click)="removing.set(m)">Retirer son accès</button>
                }
              </div>
            }
          </div>
        } @else if (p.role === 'owner' && billing()?.plan) {
          <div class="card">
            <p class="muted">Aucun chef rattaché. Envoie-lui un code : c'est gratuit pour lui, c'est inclus dans ton abonnement.</p>
          </div>
        }
        @if (p.role === 'owner' && billing(); as b) {
          @if (!b.plan) {
            <div class="card plan">
              <b>Choisis une formule pour inviter ton chef</b>
              <span class="muted">Le chef rejoint gratuitement : c'est inclus dans ta formule. Offre de lancement : à partir de 14,99 € par mois.</span>
              <a class="btn" [routerLink]="['/chantiers', p.id, 'abonnement']">Voir les formules</a>
            </div>
          } @else {
            @if (chefs().length < b.chefLimit) {
              <a class="btn secondary" [routerLink]="['/chantiers', p.id, 'inviter']">{{ chefs().length ? 'Inviter un autre chef' : 'Inviter mon chef de chantier' }}</a>
            }
            <a class="btn link" [routerLink]="['/chantiers', p.id, 'abonnement']">Mon abonnement</a>
          }
        }
      } @else if (!error()) {
        <p class="muted" role="status">Chargement…</p>
      }
    </main>

    @if (confirming(); as s) {
      <div class="scrim" (click)="confirming.set(null)"></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-t">
        <h2 id="sheet-t">Valider « {{ s.name }} » ?</h2>
        <p>Le chef de chantier a déclaré l'étape terminée. Une fois validée, tu peux verser {{ money(s.amountCents) }} avec ton service habituel.</p>
        <p class="muted small">Batimboa ne touche jamais ton argent. Tu pourras annuler tant que l'étape suivante n'a pas avancé.</p>
        <button class="btn" type="button" (click)="act(s, 'validate')" [disabled]="busy()">Oui, valider l'étape</button>
        <button class="btn secondary" type="button" (click)="confirming.set(null)">Pas encore</button>
      </div>
    }
    @if (removing(); as m) {
      <div class="scrim" (click)="removing.set(null)"></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="rm-t">
        <h2 id="rm-t">Retirer l'accès de {{ m.displayName }} ?</h2>
        <p>Il ne verra plus ce chantier et ne pourra plus envoyer de preuves. L'historique reste dans ton dossier.</p>
        <button class="btn danger-bg" type="button" (click)="remove(m.userId)" [disabled]="busy()">Retirer son accès</button>
        <button class="btn secondary" type="button" (click)="removing.set(null)">Garder</button>
      </div>
    }
  `,
  styles: `
    .ruler { display: flex; gap: 4px; }
    .ruler span { flex: 1; height: 10px; border-radius: 2px; background: var(--line); }
    .ruler span.d { background: var(--blue); }
    .ruler span.c { background: var(--blue-soft); outline: 2px solid var(--blue); outline-offset: -2px; }
    .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .stats .card { display: flex; flex-direction: column; font-size: 14px; }
    .stats strong { font-size: 20px; line-height: 28px; }
    .plan { display: flex; flex-direction: column; gap: 8px; }
    .alert { display: flex; flex-direction: column; gap: 10px; }
    .undo { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
    .timeline { list-style: none; margin: 0; padding: 0; }
    .timeline li { position: relative; display: grid; grid-template-columns: 28px 1fr; gap: 12px; padding-bottom: 16px; }
    .dot { width: 28px; height: 28px; border-radius: 999px; border: 2px solid #c3cadb; background: #fff; color: var(--muted); display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 600; z-index: 1; }
    .dot.done { background: var(--blue); border-color: var(--blue); }
    .dot.cur { border-color: var(--blue); color: var(--blue); }
    .line { position: absolute; left: 13px; top: 32px; bottom: 4px; width: 2px; background: var(--line); }
    .line.done { background: var(--blue); }
    .body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    li.active .body { background: #fff; border: 1.5px solid var(--blue); border-radius: var(--r); padding: 14px; }
    .head { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
    .amt { font-weight: 500; white-space: nowrap; }
    .meta { font-size: 13px; color: var(--muted); }
    .meta.ok { color: var(--green); }
    .meta.warn { color: var(--amber); }
    .body .btn.link { align-self: flex-start; font-size: 14px; font-weight: 500; }
    .edit { display: flex; flex-direction: column; gap: 12px; margin-top: 4px; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .member { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 16px; }
    .member b { display: block; font-weight: 600; }
    .member small { font-size: 13px; }
    .danger { color: var(--red); }
    .danger-bg { background: var(--red); }
    .danger-bg:hover { background: #8a2412; }
    .scrim { position: fixed; inset: 0; background: rgba(20, 33, 61, .55); z-index: 10; }
    .sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 11; max-width: 560px; margin: 0 auto; background: #fff; border-radius: 8px 8px 0 0; padding: 20px 20px 28px; display: flex; flex-direction: column; gap: 12px; }
    .small { font-size: 13px; }
  `,
})
export class ChantierPage {
  private api = inject(Api);
  readonly id = input.required<string>();
  readonly project = signal<Project | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly confirming = signal<Step | null>(null);
  readonly removing = signal<{ userId: string; displayName: string } | null>(null);
  readonly justValidated = signal<Step | null>(null);
  readonly editing = signal<string | null>(null);
  readonly proofs = signal<Proof[]>([]);
  readonly issues = signal<Issue[]>([]);
  readonly billing = signal<Billing | null>(null);
  readonly issuesPanel = viewChild(IssuesPanel);
  readonly alertDays = SILENT_ALERT_DAYS;
  /** Days since the last photo (or since the project started), while a step is still open. */
  readonly silentDays = computed(() => {
    const p = this.project();
    // Only while the chef has work to show: a step waiting for the owner is not the chef's delay.
    const current = p?.steps.find((s) => s.id === p.currentStepId);
    if (!p || current?.status !== 'todo') return 0;
    return Math.floor((Date.now() - new Date(p.lastProofAt ?? p.createdAt).getTime()) / 86_400_000);
  });
  readonly photoSaved = signal(!!(history.state as { photoSaved?: boolean } | null)?.photoSaved);
  readonly documentUploadFailed = history.state?.documentUploadFailed === true;
  editAmount: number | null = 0;
  editMonth = '';
  readonly city = CITY_LABEL;
  readonly money = eur;

  readonly done = computed(() => this.project()?.steps.filter((s) => s.status === 'validated').length ?? 0);
  readonly total = computed(() => this.project()?.steps.reduce((a, s) => a + s.amountCents, 0) ?? 0);
  readonly paid = computed(() => this.project()?.steps.filter((s) => s.status === 'validated').reduce((a, s) => a + s.amountCents, 0) ?? 0);
  readonly chefs = computed(() => this.project()?.members.filter((m) => m.role === 'chef') ?? []);

  private outbox = inject(Outbox);

  constructor() {
    // When a queued photo reaches the server, refresh the page (the network is back).
    let first = true;
    effect(() => {
      this.outbox.delivered();
      if (first) { first = false; return; }
      untracked(() => { this.photoSaved.set(false); void this.reload(); });
    });
  }

  ngOnInit() {
    if (this.photoSaved() || this.documentUploadFailed) {
      history.replaceState({ ...history.state, photoSaved: false, documentUploadFailed: false }, '');
    }
    this.reload();
  }

  async reload() {
    try {
      const p = await this.api.project(this.id());
      this.project.set(p);
      this.error.set('');
      // The chef's phone keeps the step list so the camera works on site without network.
      if (p.role === 'owner') this.api.billing(p.id).then((b) => this.billing.set(b), () => undefined);
      if (p.role === 'chef') localStorage.setItem(`bt:project:${p.id}`, JSON.stringify({ ...p, members: [] }));
    } catch (e) {
      const cached = (e as { status?: number }).status === 0 ? localStorage.getItem(`bt:project:${this.id()}`) : null;
      if (cached && !this.project()) this.project.set(JSON.parse(cached) as Project);
      this.error.set(cached ? 'Hors ligne : tu vois la dernière version enregistrée sur ce téléphone.' : (e as Error).message);
    }
  }

  hasDefect(stepId: string) { return this.issues().some((i) => i.stepId === stepId && i.kind === 'malfacon' && i.status !== 'resolved'); }
  isLate(s: Step) { return s.status !== 'validated' && !!s.plannedFor && s.plannedFor < thisMonth(); }

  askExplanation() {
    this.issuesPanel()?.open('retard', `Aucune photo depuis ${this.silentDays()} jours. Où en est le chantier, et quand reprend-il ?`);
    setTimeout(() => document.getElementById('is-desc')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  hasProof(stepId: string) { return this.proofs().some((x) => x.stepId === stepId); }

  meta(s: Step) {
    const when = s.plannedFor ? monthLabel(s.plannedFor) : null;
    if (s.status === 'validated') return 'Validée' + (s.validatedAt ? ` le ${new Date(s.validatedAt).toLocaleDateString('fr-FR')}` : '');
    if (s.status === 'submitted') return this.project()?.role === 'owner' ? 'Terminée selon le chef, en attente de ta validation' : 'Envoyée au propriétaire, en attente de validation';
    if (this.isLate(s)) return `En retard : prévue en ${when}`;
    return when ? `Prévue en ${when}` : 'Pas encore de date';
  }

  async act(s: Step, action: 'submit' | 'validate' | 'reopen') {
    this.busy.set(true);
    try {
      await this.api.stepAction(this.id(), s.id, action);
      this.confirming.set(null);
      this.justValidated.set(action === 'validate' ? s : null);
      await this.reload();
    } catch (e) {
      this.error.set((e as Error).message);
      this.confirming.set(null);
    } finally {
      this.busy.set(false);
    }
  }

  startEdit(s: Step) {
    this.editAmount = Math.round(s.amountCents / 100);
    this.editMonth = s.plannedFor ?? '';
    this.editing.set(s.id);
  }

  amountValid() {
    return this.editAmount !== null && Number.isInteger(this.editAmount) && this.editAmount >= 0 && this.editAmount <= 1_000_000;
  }

  async saveEdit(s: Step) {
    if (!this.amountValid() || this.editAmount === null) return;
    this.busy.set(true);
    try {
      await this.api.updateStep(this.id(), s.id, {
        amountCents: this.editAmount * 100,
        plannedFor: this.editMonth || null,
      });
      this.editing.set(null);
      await this.reload();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(userId: string) {
    this.busy.set(true);
    try {
      await this.api.removeMember(this.id(), userId);
      this.removing.set(null);
      await this.reload();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
