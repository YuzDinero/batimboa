import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api, ApiError } from '../core/api';
import { Session } from '../core/session';

@Component({
  selector: 'bt-connexion',
  imports: [FormsModule, RouterLink],
  template: `
    <main class="page">
      <div class="brand">
        <svg width="21" height="32" viewBox="24 4 72 112" aria-hidden="true"><rect x="51" y="8" width="18" height="34" rx="9" fill="#14213D"/><rect x="57" y="40" width="6" height="14" fill="#14213D"/><path fill="#2346D1" fill-rule="evenodd" d="M60 114 L30 70 Q60 44 90 70 Z M67 74 A7 7 0 1 0 53 74 A7 7 0 1 0 67 74 Z"/></svg>
        <span>batimboa</span>
      </div>
      <h1>{{ mode() === 'in' ? 'Content de te revoir' : 'Crée ton compte' }}</h1>
      <p class="muted">Ton chantier au pays, vérifié à chaque étape.</p>

      <div class="seg" role="group" aria-label="Choix">
        <button type="button" [attr.aria-pressed]="mode() === 'in'" (click)="mode.set('in')">J'ai un compte</button>
        <button type="button" [attr.aria-pressed]="mode() === 'up'" (click)="mode.set('up')">Nouveau compte</button>
      </div>

      <form class="card form" (ngSubmit)="submit()" novalidate>
        @if (mode() === 'up') {
          <div class="field">
            <label for="name">Ton prénom</label>
            <input id="name" name="name" autocomplete="given-name" [(ngModel)]="name" required maxlength="80"
              placeholder="Amina" aria-describedby="name-hint" />
            <span class="hint" id="name-hint">80 caractères maximum.</span>
          </div>
        }
        <div class="field">
          <label for="email">E-mail</label>
          <input id="email" name="email" type="email" autocomplete="email" inputmode="email" [(ngModel)]="email"
            required maxlength="254" aria-describedby="email-hint" />
          <span class="hint" id="email-hint">Par exemple <b>amina&#64;example.com</b></span>
        </div>
        <div class="field">
          <label for="pw">Mot de passe</label>
          <input id="pw" name="pw" type="password" [attr.autocomplete]="mode() === 'in' ? 'current-password' : 'new-password'"
            [(ngModel)]="password" required [attr.aria-describedby]="mode() === 'up' ? 'pw-hint' : null" />
          @if (mode() === 'up') { <span class="hint" id="pw-hint">Choisis une phrase de 12 à 128 caractères.</span> }
        </div>
        @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }
        <button class="btn" type="submit" [disabled]="busy()">{{ busy() ? 'Un instant…' : mode() === 'in' ? 'Me connecter' : 'Créer mon compte' }}</button>
      </form>
      <p class="muted small">Chef de chantier ? Crée un compte, puis entre le code reçu du propriétaire. C'est gratuit pour toi.</p>
      <a class="small" routerLink="/budget">Estimer le coût d'une maison sans compte</a>
    </main>
  `,
  styles: `
    .brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 20px; margin: 16px 0 8px; }
    .form { display: flex; flex-direction: column; gap: 16px; }
    .small { font-size: 14px; }
  `,
})
export class Connexion {
  private api = inject(Api);
  private session = inject(Session);
  private router = inject(Router);
  readonly suite = input<string>();
  /** Referral code from a shared link: /connexion?parrain=AWA-7K2Q. */
  readonly parrain = input<string>();

  ngOnInit() {
    const code = this.parrain();
    if (code) {
      sessionStorage.setItem('bt:parrain', code);
      this.mode.set('up');
    }
  }
  readonly mode = signal<'in' | 'up'>('in');
  readonly busy = signal(false);
  readonly error = signal('');
  email = '';
  password = '';
  name = '';

  async submit() {
    this.error.set('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim())) return this.error.set('Entre une adresse e-mail valide.');
    if (this.mode() === 'up') {
      if (!this.name.trim()) return this.error.set('Entre ton prénom.');
      if (this.password.length < 12 || this.password.length > 128) return this.error.set('Utilise entre 12 et 128 caractères pour ton mot de passe.');
    }
    this.busy.set(true);
    try {
      const user = this.mode() === 'in'
        ? await this.api.signIn(this.email.trim(), this.password)
        : await this.api.signUp(this.email.trim(), this.password, this.name.trim());
      this.session.set(user);
      const ref = sessionStorage.getItem('bt:parrain');
      if (ref && this.mode() === 'up') {
        // Best effort: a wrong code must not block the new account. It can be entered later on the referral page.
        await this.api.applyReferral(ref).catch(() => undefined);
        sessionStorage.removeItem('bt:parrain');
      }
      const next = this.suite();
      await this.router.navigateByUrl(next?.startsWith('/') && !next.startsWith('//') ? next : '/chantiers');
    } catch (e) {
      this.error.set((e as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }
}
