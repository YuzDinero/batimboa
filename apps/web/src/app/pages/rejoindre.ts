import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api } from '../core/api';
import { Topbar } from '../ui/topbar';

@Component({
  selector: 'bt-rejoindre',
  imports: [Topbar, FormsModule],
  template: `
    <bt-topbar back="/chantiers" backLabel="Mes chantiers" />
    <main class="page">
      <h1>Rejoindre un chantier</h1>
      <p class="muted">Entre le code que le propriétaire t'a envoyé. C'est gratuit pour toi.</p>
      <form class="card form" (ngSubmit)="join()" novalidate>
        <div class="field">
          <label for="code">Code d'accès</label>
          <input id="code" name="code" class="mono" [(ngModel)]="code" autocomplete="one-time-code"
            autocapitalize="characters" spellcheck="false" placeholder="BAT-…" aria-describedby="code-hint" required />
          <span class="hint" id="code-hint">Garde les deux tirets, comme dans <b class="mono">BAT-A27-K4P9QX</b>.</span>
        </div>
        @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
        <button class="btn" type="submit" [disabled]="busy()">{{ busy() ? 'Vérification…' : 'Rejoindre' }}</button>
      </form>
    </main>
  `,
  styles: `.form { display: flex; flex-direction: column; gap: 16px; } input.mono { letter-spacing: .04em; text-transform: uppercase; }`,
})
export class Rejoindre {
  private api = inject(Api);
  private router = inject(Router);
  code = '';
  readonly busy = signal(false);
  readonly error = signal('');

  async join() {
    const code = this.code.toUpperCase().replace(/\s+/g, '');
    if (!/^BAT-[A-Z]\d{2}-[A-Z0-9]{6}$/.test(code)) return this.error.set('Vérifie que ton code suit le format BAT-A27-K4P9QX.');
    this.busy.set(true);
    this.error.set('');
    try {
      const { projectId } = await this.api.join(code);
      await this.router.navigate(['/chantiers', projectId]);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
