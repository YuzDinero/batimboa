import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Session } from '../core/session';

/** Page header: back link or logo, title, and the account button. */
@Component({
  selector: 'bt-topbar',
  imports: [RouterLink],
  template: `
    <header>
      @if (back()) {
        <a class="icon" [routerLink]="back()" [attr.aria-label]="'Retour, ' + backLabel()">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
        </a>
      } @else {
        <a class="logo" routerLink="/chantiers" aria-label="Batimboa, mes chantiers">
          <svg width="17" height="26" viewBox="24 4 72 112" aria-hidden="true"><rect x="51" y="8" width="18" height="34" rx="9" fill="#14213D"/><rect x="57" y="40" width="6" height="14" fill="#14213D"/><path fill="#2346D1" fill-rule="evenodd" d="M60 114 L30 70 Q60 44 90 70 Z M67 74 A7 7 0 1 0 53 74 A7 7 0 1 0 67 74 Z"/></svg>
          batimboa
        </a>
      }
      <span class="spacer"></span>
      @if (session.user(); as u) {
        <button type="button" class="avatar" (click)="session.signOut()" [attr.aria-label]="'Se déconnecter (' + u.displayName + ')'" title="Se déconnecter">
          {{ initials(u.displayName) }}
        </button>
      }
    </header>
  `,
  styles: `
    header { position: sticky; top: 0; z-index: 5; background: #fff; border-bottom: 1px solid var(--line); display: flex; align-items: center; gap: 4px; padding: 6px 12px; min-height: 56px; }
    .spacer { flex: 1; }
    .logo { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 17px; color: var(--ink); text-decoration: none; padding: 0 8px; min-height: 44px; }
    .icon { width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; color: var(--ink); }
    .avatar { width: 40px; height: 40px; border-radius: 999px; border: 0; background: var(--blue); color: #fff; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  `,
})
export class Topbar {
  readonly session = inject(Session);
  readonly back = input<string | null>(null);
  readonly backLabel = input('page précédente');
  initials(name: string) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';
  }
}
