import { Component, inject, input, signal } from '@angular/core';
import { Api } from '../core/api';
import { Topbar } from '../ui/topbar';

@Component({
  selector: 'bt-inviter',
  imports: [Topbar],
  template: `
    <bt-topbar [back]="'/chantiers/' + id()" backLabel="Chantier" />
    <main class="page">
      <h1>Inviter ton chef de chantier</h1>
      <p class="muted">Il crée un compte gratuit et entre ce code. Le code ne marche qu'une fois et expire dans 7 jours.</p>
      @if (code(); as c) {
        <div class="card code">
          <span class="muted">Son code d'accès</span>
          <strong class="mono">{{ c }}</strong>
          <span class="muted small">Affiché une seule fois. Si tu le perds, crée un nouveau code : l'ancien ne marchera plus.</span>
        </div>
        <a class="btn" [href]="whatsapp(c)" target="_blank" rel="noopener">Envoyer par WhatsApp</a>
        <button class="btn secondary" type="button" (click)="copy(c)">{{ copied() ? 'Copié ✓' : 'Copier le code' }}</button>
        <p class="muted small">Le message ne dit pas que tu construis : seulement le code et le lien de l'app.</p>
      } @else {
        <button class="btn" type="button" (click)="create()" [disabled]="busy()">{{ busy() ? 'Un instant…' : 'Créer son code' }}</button>
      }
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
    </main>
  `,
  styles: `
    .code { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
    .code strong { font-size: 24px; letter-spacing: .04em; }
    .small { font-size: 13px; }
  `,
})
export class Inviter {
  private api = inject(Api);
  readonly id = input.required<string>();
  readonly code = signal<string | null>(null);
  readonly busy = signal(false);
  readonly copied = signal(false);
  readonly error = signal('');

  async create() {
    this.busy.set(true);
    try {
      this.code.set((await this.api.createInvite(this.id())).code);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  whatsapp(code: string) {
    const text = `Bonjour, voici ton code d'accès Batimboa : ${code}\nOuvre ${location.origin}/rejoindre pour l'entrer. C'est gratuit pour toi.`;
    return 'https://wa.me/?text=' + encodeURIComponent(text);
  }

  async copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      this.copied.set(true);
    } catch {
      this.error.set('Copie impossible ici. Sélectionne le code à la main.');
    }
  }
}
