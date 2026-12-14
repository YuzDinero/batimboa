import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Api, type User } from './api';
import { Outbox } from './outbox';

/** The signed-in user, loaded once from the session cookie. */
@Injectable({ providedIn: 'root' })
export class Session {
  private api = inject(Api);
  private router = inject(Router);
  private outbox = inject(Outbox);
  readonly user = signal<User | null>(null);
  private loaded: Promise<User | null> | null = null;

  load(): Promise<User | null> {
    this.loaded ??= this.api.me().then(
      (u) => { this.user.set(u); this.outbox.start(u.id); return u; },
      () => null,
    );
    return this.loaded;
  }

  set(user: User) { this.user.set(user); this.loaded = Promise.resolve(user); this.outbox.start(user.id); }

  async signOut() {
    await this.api.signOut().catch(() => undefined);
    this.user.set(null);
    this.loaded = Promise.resolve(null);
    await this.router.navigateByUrl('/connexion');
  }
}
