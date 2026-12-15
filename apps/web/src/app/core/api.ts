import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export type City = 'douala' | 'yaounde' | 'bafoussam' | 'autre';
export type Finish = 'eco' | 'std' | 'moy';
export type Role = 'owner' | 'chef';
export type StepStatus = 'todo' | 'submitted' | 'validated';

export interface User { id: string; email: string; displayName: string; emailVerified: boolean; }
export interface ProjectSummary { id: string; code: string; name: string; city: City; role: Role; }
export type DocumentKind = 'titre-foncier' | 'permis-de-construire';
export interface ProjectDocument {
  id: string; kind: DocumentKind; name: string; bytes: number; createdAt: string;
}
export interface Step {
  id: string; position: number; name: string; amountCents: number; plannedFor: string | null;
  status: StepStatus; submittedAt: string | null; validatedAt: string | null;
}
export interface Project {
  id: string; code: string; name: string; city: City; surfaceM2: number; finish: Finish; role: Role;
  currentStepId: string | null; steps: Step[]; createdAt: string; lastProofAt: string | null; siteSet: boolean;
  members: Array<{ userId: string; displayName: string; role: Role }>;
}
export interface Challenge { id: string; stepId: string; code: string; instruction: string; expiresAt: string; fulfilled: string | null; }
export interface Proof {
  id: string; stepId: string; capturedAt: string; receivedAt: string; note: string | null;
  distanceM: number | null; onSite: boolean | null; accuracyM: number;
  offline: boolean; weak: boolean; delayMin: number; challengeId: string | null; signed: boolean;
}
export type IssueKind = 'retard' | 'malfacon' | 'autre';
export interface Issue {
  id: string; stepId: string; kind: IssueKind; description: string; status: 'open' | 'answered' | 'resolved';
  createdAt: string; answer: string | null; newDate: string | null; answeredAt: string | null; resolvedAt: string | null;
}
export type PlanId = 'ess' | 'ser' | 'pre';
export type Interval = 'month' | 'half' | 'year';
export interface Plan {
  id: PlanId; name: string; tagline: string; listMonthCents: number; prices: Record<Interval, number>; chefLimit: number; features: string[];
}
export interface Billing {
  plan: PlanId | null; interval: Interval | null; status: string | null; currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean; chefLimit: number; paymentsEnabled: boolean; simulation: boolean; simulated: boolean;
}
export interface Referral { code: string; link: string; rewards: number; earnedCents: number; hasReferrer: boolean; canApply: boolean; }
export interface Estimate {
  lowFcfa: number; highFcfa: number; lowEurCents: number; highEurCents: number;
  steps: Array<{ name: string; share: number; lowEurCents: number; highEurCents: number }>;
}

/** Thin typed wrapper over the API. Every call returns a promise; errors carry the API's French message. */
@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);

  me() { return this.call<User>(this.http.get<User>('/api/me')); }
  signIn(email: string, password: string) { return this.call<User>(this.http.post<User>('/api/auth/sign-in', { email, password })); }
  signUp(email: string, password: string, displayName: string) {
    return this.call<User>(this.http.post<User>('/api/auth/sign-up', { email, password, displayName }));
  }
  signOut() { return this.call<void>(this.http.post<void>('/api/auth/sign-out', {})); }

  estimate(surface: number, city: City, finish: Finish) {
    return this.call<Estimate>(this.http.get<Estimate>('/api/estimate', { params: { surface, city, finish } }));
  }
  projects() { return this.call<ProjectSummary[]>(this.http.get<ProjectSummary[]>('/api/projects')); }
  project(id: string) { return this.call<Project>(this.http.get<Project>(`/api/projects/${id}`)); }
  createProject(body: { name: string; city: City; surfaceM2: number; finish: Finish }) {
    return this.call<{ id: string; code: string }>(this.http.post<{ id: string; code: string }>('/api/projects', body));
  }
  updateStep(pid: string, sid: string, body: Partial<Pick<Step, 'name' | 'amountCents' | 'plannedFor'>>) {
    return this.call<void>(this.http.patch<void>(`/api/projects/${pid}/steps/${sid}`, body));
  }
  stepAction(pid: string, sid: string, action: 'submit' | 'validate' | 'reopen') {
    return this.call<void>(this.http.post<void>(`/api/projects/${pid}/steps/${sid}/${action}`, {}));
  }
  createInvite(pid: string) {
    return this.call<{ code: string; expiresAt: string }>(this.http.post<{ code: string; expiresAt: string }>(`/api/projects/${pid}/invites`, {}));
  }
  removeMember(pid: string, uid: string) { return this.call<void>(this.http.delete<void>(`/api/projects/${pid}/members/${uid}`)); }
  join(code: string) { return this.call<{ projectId: string }>(this.http.post<{ projectId: string }>('/api/join', { code })); }

  documents(pid: string) {
    return this.call<ProjectDocument[]>(this.http.get<ProjectDocument[]>(`/api/projects/${pid}/documents`));
  }
  addDocument(pid: string, kind: DocumentKind, file: File) {
    const form = new FormData();
    form.append('file', file);
    return this.call<ProjectDocument>(this.http.post<ProjectDocument>(`/api/projects/${pid}/documents/${kind}`, form));
  }
  documentUrl(pid: string, id: string) { return `/api/projects/${pid}/documents/${id}`; }
  removeDocument(pid: string, id: string) {
    return this.call<void>(this.http.delete<void>(this.documentUrl(pid, id)));
  }

  registerDevice(publicKeyJwk: JsonWebKey) {
    return this.call<{ deviceId: string }>(this.http.post<{ deviceId: string }>('/api/devices', { publicKeyJwk }));
  }
  challenges(pid: string) { return this.call<Challenge[]>(this.http.get<Challenge[]>(`/api/projects/${pid}/challenges`)); }
  createChallenge(pid: string, stepId: string, instruction: string) {
    return this.call<Challenge>(this.http.post<Challenge>(`/api/projects/${pid}/challenges`, { stepId, instruction }));
  }
  proofs(pid: string) { return this.call<Proof[]>(this.http.get<Proof[]>(`/api/projects/${pid}/proofs`)); }
  proofImageUrl(pid: string, proofId: string) { return `/api/projects/${pid}/proofs/${proofId}/image`; }
  uploadProof(pid: string, photo: Blob, meta: object) {
    const form = new FormData();
    form.append('meta', JSON.stringify(meta));
    form.append('photo', photo, 'photo.jpg');
    return this.call<{ id: string }>(this.http.post<{ id: string }>(`/api/projects/${pid}/proofs`, form));
  }
  setSiteFromProof(pid: string, proofId: string) {
    return this.call<void>(this.http.post<void>(`/api/projects/${pid}/proofs/${proofId}/site`, {}));
  }

  issues(pid: string) { return this.call<Issue[]>(this.http.get<Issue[]>(`/api/projects/${pid}/issues`)); }
  createIssue(pid: string, body: { stepId: string; kind: IssueKind; description: string }) {
    return this.call<{ id: string }>(this.http.post<{ id: string }>(`/api/projects/${pid}/issues`, body));
  }
  answerIssue(pid: string, iid: string, body: { answer: string; newDate: string | null }) {
    return this.call<void>(this.http.post<void>(`/api/projects/${pid}/issues/${iid}/answer`, body));
  }
  resolveIssue(pid: string, iid: string) { return this.call<void>(this.http.post<void>(`/api/projects/${pid}/issues/${iid}/resolve`, {})); }

  plans() { return this.call<Plan[]>(this.http.get<Plan[]>('/api/plans')); }
  billing(pid: string) { return this.call<Billing>(this.http.get<Billing>(`/api/projects/${pid}/billing`)); }
  checkout(pid: string, plan: PlanId, interval: Interval) {
    return this.call<{ url: string }>(this.http.post<{ url: string }>(`/api/projects/${pid}/billing/checkout`, { plan, interval }));
  }
  stopSimulation(pid: string) { return this.call<void>(this.http.post<void>(`/api/projects/${pid}/billing/simulation/stop`, {})); }
  portal(pid: string) { return this.call<{ url: string }>(this.http.post<{ url: string }>(`/api/projects/${pid}/billing/portal`, {})); }
  referral() { return this.call<Referral>(this.http.get<Referral>('/api/referral')); }
  applyReferral(code: string) { return this.call<void>(this.http.post<void>('/api/referral', { code })); }

  private async call<T>(obs: import('rxjs').Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(obs);
    } catch (e) {
      throw new ApiError(e as HttpErrorResponse);
    }
  }
}

export class ApiError extends Error {
  readonly status: number;
  constructor(res: HttpErrorResponse) {
    const body = res.error as { message?: string | string[] } | null;
    const msg = Array.isArray(body?.message) ? body.message[0] : body?.message;
    super(
      res.status === 0 ? 'Pas de connexion. Réessaie quand le réseau revient.'
      : res.status === 400 && !msg?.match(/[éèàç]/) ? 'Vérifie les informations saisies.'
      : res.status === 429 ? 'Trop de tentatives. Patiente quelques minutes.'
      : res.status === 503 && !msg?.match(/[éèàç’]/) ? 'Service momentanément indisponible. Réessaie plus tard.'
      : msg || 'Une erreur est survenue. Réessaie.',
    );
    this.status = res.status;
  }
}
