import { Component, computed, inject, input, resource, signal } from '@angular/core';
import { Api, type DocumentKind, type ProjectDocument } from '../core/api';

const categories: { kind: DocumentKind; label: string }[] = [
  { kind: 'titre-foncier', label: 'Titre foncier' },
  { kind: 'permis-de-construire', label: 'Permis de construire' },
];

interface PendingDocument { kind: DocumentKind; file: File }

@Component({
  selector: 'bt-documents',
  template: `
    <details class="card" [open]="!projectId() || uploadFailed()">
      <summary>
        <span>Documents du chantier</span>
        <small>Facultatifs</small>
        @if (projectId()) { <span class="subtitle">Titre foncier et permis de construire</span> }
      </summary>
      <div class="content">
        <p>Toi seul peux consulter ces pièces. Batimboa les conserve dans ton dossier sans les vérifier.</p>
        @if (!projectId()) { <p>Tu peux les joindre maintenant ou après la création du chantier.</p> }
        <p class="muted" id="document-formats">Ajoute un fichier à la fois, au format PDF (.pdf), JPEG (.jpg ou .jpeg) ou PNG (.png). 10 Mo maximum par fichier.</p>
        @if (uploadFailed()) {
          <p class="banner warn" role="alert">Chantier créé. Certains fichiers n’ont pas pu être ajoutés. Vérifie la liste et ajoute les pièces manquantes.</p>
        }
        @if (saved.error(); as problem) {
          <p class="banner err" role="alert">{{ problem.message }}</p>
          <button type="button" class="btn secondary" (click)="saved.reload()">Réessayer</button>
        } @else if (saved.isLoading()) {
          <p role="status">Chargement des documents…</p>
        } @else {
          @for (group of groups(); track group.kind) {
            <section>
              <div class="line">
                <h3>{{ group.label }}</h3>
                <input type="file" #picker hidden accept="application/pdf,image/jpeg,image/png"
                  (change)="select(group.kind, picker)" />
                <button class="btn link" type="button" [disabled]="disabled() || busy()"
                  aria-describedby="document-formats" [attr.aria-label]="'Ajouter un fichier · ' + group.label" (click)="picker.click()">+ Ajouter</button>
              </div>
              @for (item of group.pending; track item) {
                <div class="line">
                  <span class="filename">{{ item.file.name }}</span>
                  <button type="button" class="btn link danger" [disabled]="disabled()"
                    (click)="discard(item)" [attr.aria-label]="'Retirer ' + item.file.name">Retirer</button>
                </div>
              }
              @for (doc of group.saved; track doc.id) {
                <div class="file">
                  <div class="filename">{{ doc.name }}</div>
                  <div class="muted">{{ date(doc.createdAt) }} · {{ size(doc.bytes) }}</div>
                  @if (confirming() === doc.id) {
                    <p>Supprimer définitivement ce fichier du dossier ?</p>
                    <div class="line">
                      <button type="button" class="btn link" (click)="confirming.set('')" [disabled]="busy()">Annuler</button>
                      <button type="button" class="btn link danger" (click)="remove(doc)" [disabled]="busy()">Oui, supprimer</button>
                    </div>
                  } @else {
                    <div class="line">
                      <a class="btn link" [href]="api.documentUrl(projectId()!, doc.id)" download
                        [attr.aria-label]="'Télécharger ' + doc.name">Télécharger</a>
                      <button type="button" class="btn link danger" (click)="confirming.set(doc.id)" [disabled]="busy()"
                        [attr.aria-label]="'Supprimer ' + doc.name">Supprimer</button>
                    </div>
                  }
                </div>
              }
            </section>
          }
        }
        @if (busy()) { <p role="status">Mise à jour du dossier…</p> }
        @if (error()) { <p class="banner err" role="alert">{{ error() }}</p> }
      </div>
    </details>
  `,
  styles: `
    summary { cursor: pointer; font-size: 16px; font-weight: 600; }
    summary small { margin-left: 6px; font-weight: 400; color: var(--muted); }
    .subtitle { display: block; font-size: 13px; font-weight: 400; color: var(--muted); }
    .content { display: grid; gap: 8px; margin-top: 12px; font-size: 14px; }
    section { border-top: 1px solid var(--line); min-width: 0; }
    .line { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    h3 { font-size: 15px; }
    .btn.link { font-size: 14px; flex-shrink: 0; }
    .danger { color: var(--red); }
    .file { padding: 8px 12px 0; margin-top: 6px; border-radius: var(--r); background: var(--bg); }
    .filename { overflow-wrap: anywhere; font-weight: 500; }
    .muted { font-size: 13px; }
  `,
})
export class DocumentsPanel {
  readonly api = inject(Api);
  readonly projectId = input<string>();
  readonly disabled = input(false);
  readonly uploadFailed = input(false);
  readonly busy = signal(false);
  readonly confirming = signal('');
  readonly error = signal('');
  private readonly pending = signal<PendingDocument[]>([]);
  readonly saved = resource({ params: this.projectId, loader: ({ params }) => this.api.documents(params) });
  readonly groups = computed(() => categories.map(category => ({
    ...category,
    pending: this.pending().filter(item => item.kind === category.kind),
    saved: this.saved.value()?.filter(doc => doc.kind === category.kind) ?? [],
  })));

  async select(kind: DocumentKind, picker: HTMLInputElement) {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file || this.disabled() || this.busy()) return;
    this.error.set('');
    if (!file.size) return this.error.set('Le fichier est vide.');
    if (file.size > 10 * 1024 * 1024) return this.error.set('Le fichier dépasse 10 Mo.');
    if (file.type && !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
      return this.error.set('Choisis un fichier PDF, JPEG ou PNG.');
    }
    const id = this.projectId();
    if (!id) {
      this.pending.update(items => [...items, { kind, file }]);
      return;
    }
    await this.change(() => this.api.addDocument(id, kind, file));
  }

  discard(item: PendingDocument) {
    this.pending.update(items => items.filter(other => other !== item));
  }

  // Upload only once the project exists. A failed transfer must never cause a second project to be created.
  async uploadPending(projectId: string): Promise<boolean> {
    for (const item of this.pending()) {
      try {
        await this.api.addDocument(projectId, item.kind, item.file);
        this.discard(item);
      } catch {
        // Continue with the other files, then warn the owner in the new project's folder.
      }
    }
    return this.pending().length === 0;
  }

  async remove(doc: ProjectDocument) {
    const id = this.projectId();
    if (id && this.confirming() === doc.id) await this.change(() => this.api.removeDocument(id, doc.id));
  }

  private async change(action: () => Promise<unknown>) {
    this.busy.set(true);
    this.error.set('');
    try {
      await action();
      this.confirming.set('');
      this.saved.reload();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  date(iso: string) { return new Date(iso).toLocaleDateString('fr-FR'); }
  size(bytes: number) {
    return bytes < 1024 * 1024 ? Math.ceil(bytes / 1024) + ' Ko' : (bytes / (1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo';
  }
}
