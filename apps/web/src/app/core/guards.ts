import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Session } from './session';

export const signedIn: CanActivateFn = async (_route, state) => {
  // inject() only works before the first await.
  const session = inject(Session);
  const router = inject(Router);
  const user = await session.load();
  return user ? true : router.createUrlTree(['/connexion'], { queryParams: { suite: state.url } });
};
