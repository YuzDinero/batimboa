import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, type Challenge, type Project, type Proof } from '../core/api';
import { Outbox } from '../core/outbox';

const DEFAULT_INSTRUCTION = 'Photographie le papier posé sur le mur le plus récent.';

/** Photos of the site, what each one proves, the owner's code challenges and the photos waiting for network. */
@Component({
  selector: 'bt-proofs',
  imports: [FormsModule, RouterLink],
  template: `
    <h2>Photos du chantier</h2>

    @if (waiting().length) {
      <div class="banner warn" role="status">
        {{ waiting().length === 1 ? '1 photo attend' : waiting().length + ' photos attendent' }} le réseau sur ce téléphone.
        Elles partiront toutes seules dès que la connexion revient.
        @if (outbox.sending()) { <b>Envoi en cours…</b> }
      </div>
    }
    @for (f of refused(); track f.id) {
      <div class="banner err refused" role="alert">
        <span>Photo du {{ date(f.createdAt) }} refusée : {{ f.error }}</span>
        <button class="btn link" type="button" (click)="outbox.remove(f.id)">Supprimer</button>
      </div>
    }

    @if (project().role === 'chef' && project().currentStepId) {
      @if (openChallenge(); as c) {
        <div class="banner warn challenge" role="note">
          <b>Le propriétaire demande une photo maintenant.</b>
          <span>Écris <span class="mono code">{{ c.code }}</span> sur un papier et mets-le dans la photo. {{ c.instruction }}</span>
          <small>Avant {{ time(c.expiresAt) }}</small>
        </div>
      }
      <a class="btn" [routerLink]="['/chantiers', project().id, 'photo']">Prendre une photo de l'étape</a>
    }

    @if (project().role === 'owner' && project().currentStepId) {
      @if (openChallenge(); as c) {
        <div class="card challenge">
          <b>Défi envoyé : code <span class="mono code">{{ c.code }}</span></b>
          <span class="muted">Le chef doit envoyer une photo avec ce code écrit sur un papier avant {{ time(c.expiresAt) }}. {{ c.instruction }}</span>
        </div>
      } @else if (asking()) {
        <form class="card ask" (ngSubmit)="ask()">
          <div class="field">
            <label for="instr">Ce que tu veux voir</label>
            <input id="instr" name="instr" maxlength="200" [(ngModel)]="instruction" required
              placeholder="Montre le mur nord et le code." aria-describedby="instr-hint" />
            <span class="hint" id="instr-hint">Écris une consigne de 3 à 200 caractères. Le chef aura 2 heures pour photographier le code à 4 chiffres écrit sur papier.</span>
          </div>
          <div class="row2">
            <button class="btn secondary" type="button" (click)="asking.set(false)">Annuler</button>
            <button class="btn" type="submit" [disabled]="busy() || instruction.trim().length < 3">Envoyer le défi</button>
          </div>
        </form>
      } @else {
        <button class="btn secondary" type="button" (click)="asking.set(true)">Demander une photo maintenant</button>
      }
    }

    @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }

    @if (proofs().length) {
      <ul class="grid">
        @for (p of proofs(); track p.id) {
          <li class="card proof">
            <button type="button" class="thumb" (click)="viewing.set(p)" [attr.aria-label]="'Agrandir la photo du ' + date(p.capturedAt)">
              <img [src]="api.proofImageUrl(project().id, p.id)" alt="" loading="lazy" />
            </button>
            <div class="info">
              <b>{{ stepName(p.stepId) }}</b>
              <span class="muted">{{ date(p.capturedAt) }} à {{ time(p.capturedAt) }}</span>
              @if (p.note) { <span>{{ p.note }}</span> }
              <span class="pills">
                @if (p.onSite === true) { <span class="pill ok">Sur le chantier · {{ dist(p.distanceM!) }}</span> }
                @else if (p.onSite === false) { <span class="pill warn">À {{ dist(p.distanceM!) }} du chantier</span> }
                @else { <span class="pill todo">Lieu du chantier pas encore fixé</span> }
                @if (p.challengeId) { <span class="pill ok">Défi réussi</span> }
                @if (p.weak) { <span class="pill warn">Envoyée {{ delay(p.delayMin) }} après</span> }
                @else if (p.offline) { <span class="pill todo">Prise hors ligne, envoyée {{ delay(p.delayMin) }} après</span> }
              </span>
              @if (project().role === 'owner' && p.onSite === null) {
                <button class="btn link" type="button" (click)="setSite(p)" [disabled]="busy()">C'est bien l'emplacement de mon terrain</button>
              }
            </div>
          </li>
        }
      </ul>
    } @else if (loaded()) {
      <div class="card"><p class="muted">Aucune photo pour l'instant. {{ project().role === 'chef' ? 'Chaque étape terminée doit avoir au moins une photo.' : 'Le chef ajoute les photos depuis son téléphone, sur le chantier.' }}</p></div>
    }

    @if (viewing(); as p) {
      <div class="scrim" (click)="viewing.set(null)"></div>
      <div class="full" role="dialog" aria-modal="true" aria-label="Photo agrandie">
        <img [src]="api.proofImageUrl(project().id, p.id)" alt="Photo du chantier" />
        <button class="btn secondary" type="button" (click)="viewing.set(null)">Fermer</button>
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; }
    h2 { margin: 8px 0 0; }
    .refused { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .challenge { display: flex; flex-direction: column; gap: 4px; }
    .code { font-size: 18px; letter-spacing: 2px; }
    .ask { display: flex; flex-direction: column; gap: 12px; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .grid { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .proof { display: grid; grid-template-columns: 96px 1fr; gap: 12px; padding: 10px; }
    .thumb { padding: 0; border: 0; background: #e4e7ee; border-radius: 6px; overflow: hidden; width: 96px; height: 96px; cursor: zoom-in; }
    .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .info { display: flex; flex-direction: column; gap: 4px; font-size: 14px; min-width: 0; }
    .pills { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
    .info .btn.link { align-self: flex-start; min-height: 36px; font-size: 14px; padding: 0; }
    .scrim { position: fixed; inset: 0; background: rgba(14, 22, 38, .85); z-index: 10; }
    .full { position: fixed; inset: 16px; z-index: 11; display: flex; flex-direction: column; gap: 12px; align-items: center; justify-content: center; }
    .full img { max-width: 100%; max-height: calc(100% - 64px); border-radius: 6px; }
    .full .btn { max-width: 240px; }
  `,
})
export class ProofsPanel {
  readonly api = inject(Api);
  readonly outbox = inject(Outbox);
  readonly project = input.required<Project>();
  /** Emits the server's photos each time they load, so the page can tell whether the current step has one. */
  readonly loadedProofs = output<Proof[]>();
  /** Emits when the site location changes, so the page reloads. */
  readonly changed = output<void>();

  readonly proofs = signal<Proof[]>([]);
  readonly challenges = signal<Challenge[]>([]);
  readonly loaded = signal(false);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly asking = signal(false);
  readonly viewing = signal<Proof | null>(null);
  instruction = DEFAULT_INSTRUCTION;

  readonly waiting = computed(() => this.outbox.pending().filter((i) => i.projectId === this.project().id));
  readonly refused = computed(() => this.outbox.failed().filter((i) => i.projectId === this.project().id));
  readonly openChallenge = computed(() => {
    const step = this.project().currentStepId;
    const now = Date.now();
    return this.challenges().find((c) => c.stepId === step && !c.fulfilled && new Date(c.expiresAt).getTime() > now) ?? null;
  });

  constructor() {
    // Reload when the project changes or when a queued photo reaches the server.
    effect(() => {
      this.project();
      this.outbox.delivered();
      untracked(() => void this.load());
    });
    void this.outbox.refresh();
  }

  async load() {
    const pid = this.project().id;
    try {
      const [proofs, challenges] = await Promise.all([this.api.proofs(pid), this.api.challenges(pid)]);
      this.proofs.set(proofs);
      this.challenges.set(challenges);
      this.loaded.set(true);
      this.error.set('');
      this.loadedProofs.emit(proofs);
    } catch (e) {
      // Offline is already explained by the page and the outbox banner.
      if ((e as { status?: number }).status !== 0) this.error.set((e as Error).message);
    }
  }

  async ask() {
    const step = this.project().currentStepId;
    if (!step || this.instruction.trim().length < 3) return;
    this.busy.set(true);
    try {
      await this.api.createChallenge(this.project().id, step, this.instruction.trim());
      this.asking.set(false);
      this.instruction = DEFAULT_INSTRUCTION;
      await this.load();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  async setSite(p: Proof) {
    this.busy.set(true);
    try {
      await this.api.setSiteFromProof(this.project().id, p.id);
      await this.load();
      this.changed.emit();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  stepName(id: string) { return this.project().steps.find((s) => s.id === id)?.name ?? 'Étape'; }
  date(iso: string) { return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); }
  time(iso: string) { return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); }
  dist(m: number) { return m < 1000 ? `${m} m` : `${(m / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`; }
  delay(min: number) {
    if (min < 60) return `${min} min`;
    if (min < 48 * 60) return `${Math.round(min / 60)} h`;
    return `${Math.round(min / 1440)} jours`;
  }
}
