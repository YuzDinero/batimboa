import { Component, ElementRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api, type Challenge, type Project } from '../core/api';
import { Outbox } from '../core/outbox';
import { deviceKey, sha256Hex, sign } from '../core/proof-signing';
import { Session } from '../core/session';
import { Topbar } from '../ui/topbar';

const MAX_SIDE = 1600;
const GOOD_ACCURACY_M = 50;

interface Fix { lat: number; lng: number; accuracyM: number; at: number; }

/**
 * In-app camera. No gallery on purpose: a proof is a photo taken now, here, by this phone.
 * The photo is signed on the phone, kept in the outbox, then sent as soon as there is network.
 */
@Component({
  selector: 'bt-photo',
  imports: [Topbar, FormsModule],
  template: `
    <bt-topbar [back]="'/chantiers/' + id()" backLabel="Chantier" />
    <main class="page">
      @if (step(); as s) {
        <div>
          <h1>Photo de l'étape</h1>
          <p class="muted">{{ s.name }}</p>
        </div>
      }
      @if (challenge(); as c) {
        <div class="banner warn" role="note">
          <b>Défi du propriétaire :</b> écris <span class="mono code">{{ c.code }}</span> sur un papier et mets-le dans la photo. {{ c.instruction }}
        </div>
      }
      @if (error()) { <div class="banner err" role="alert">{{ error() }}</div> }

      @if (!photo()) {
        <div class="viewer">
          <video #video autoplay playsinline muted [class.hidden]="!cameraOn()"></video>
          @if (!cameraOn() && !error()) { <p class="muted center">Ouverture de la caméra…</p> }
        </div>
        <p class="gps" [class.ok]="fixQuality() === 'good'" [class.warn]="fixQuality() !== 'good'" role="status">
          @switch (fixQuality()) {
            @case ('none') { Recherche de la position… Reste dehors si possible. }
            @case ('weak') { Position approximative (± {{ fix()!.accuracyM }} m). Attends quelques secondes. }
            @default { Position trouvée (± {{ fix()!.accuracyM }} m). }
          }
        </p>
        <button class="btn" type="button" (click)="capture()" [disabled]="!cameraOn() || busy()">Prendre la photo</button>
      } @else {
        <img class="preview" [src]="previewUrl()" alt="Photo prise" />
        @if (challenge()) {
          <label class="check"><input type="checkbox" [(ngModel)]="answersChallenge" name="ch" /> Cette photo montre le code {{ challenge()!.code }}</label>
        }
        <div class="field">
          <label for="note">Note (facultative)</label>
          <input id="note" name="note" maxlength="500" [(ngModel)]="note" placeholder="Coffrage des poteaux terminé" aria-describedby="note-hint" />
          <span class="hint" id="note-hint">Décris la photo en 500 caractères maximum.</span>
        </div>
        <div class="row2">
          <button class="btn secondary" type="button" (click)="retake()" [disabled]="busy()">Reprendre</button>
          <button class="btn" type="button" (click)="save()" [disabled]="busy()">Envoyer</button>
        </div>
        <p class="muted small">Pas de réseau ? La photo reste sur ton téléphone, signée, et part toute seule dès que le réseau revient.</p>
      }
    </main>
  `,
  styles: `
    .viewer { background: #0e1626; border-radius: var(--r); aspect-ratio: 3 / 4; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    video { width: 100%; height: 100%; object-fit: cover; }
    .hidden { display: none; }
    .center { color: #c3cadb; }
    .preview { width: 100%; border-radius: var(--r); display: block; }
    .gps { font-size: 14px; margin: 0; }
    .gps.ok { color: var(--green); }
    .gps.warn { color: var(--amber); }
    .code { font-size: 18px; letter-spacing: 2px; }
    .check { display: flex; gap: 10px; align-items: center; font-size: 15px; min-height: 44px; }
    .check input { width: 20px; height: 20px; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .small { font-size: 13px; }
  `,
})
export class PhotoPage {
  private api = inject(Api);
  private outbox = inject(Outbox);
  private session = inject(Session);
  private router = inject(Router);
  readonly id = input.required<string>();
  readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  readonly project = signal<Project | null>(null);
  readonly challenges = signal<Challenge[]>([]);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly cameraOn = signal(false);
  readonly fix = signal<Fix | null>(null);
  readonly photo = signal<{ blob: Blob; capturedAt: string; fix: Fix } | null>(null);
  readonly previewUrl = signal('');
  note = '';
  answersChallenge = true;

  readonly step = computed(() => {
    const p = this.project();
    return p?.steps.find((s) => s.id === p.currentStepId) ?? null;
  });
  readonly challenge = computed(() => {
    const s = this.step();
    const now = Date.now();
    return this.challenges().find((c) => c.stepId === s?.id && !c.fulfilled && new Date(c.expiresAt).getTime() > now) ?? null;
  });
  readonly fixQuality = computed(() => {
    const f = this.fix();
    return !f ? 'none' : f.accuracyM <= GOOD_ACCURACY_M ? 'good' : 'weak';
  });

  private stream: MediaStream | null = null;
  private watchId: number | null = null;

  async ngOnInit() {
    this.watchPosition();
    try {
      const [p, c] = await Promise.all([this.api.project(this.id()), this.api.challenges(this.id()).catch(() => [])]);
      this.project.set(p);
      this.challenges.set(c);
      if (!p.currentStepId) this.error.set('Toutes les étapes sont validées.');
    } catch (e) {
      // Offline: the camera still works; we only miss the step name.
      if ((e as { status?: number }).status !== 0) this.error.set((e as Error).message);
      else this.project.set(await this.cachedProject());
    }
    await this.startCamera();
  }

  ngOnDestroy() {
    this.stopCamera();
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    if (this.previewUrl()) URL.revokeObjectURL(this.previewUrl());
  }

  private async cachedProject(): Promise<Project | null> {
    try {
      const raw = localStorage.getItem(`bt:project:${this.id()}`);
      return raw ? (JSON.parse(raw) as Project) : null;
    } catch {
      return null;
    }
  }

  private watchPosition() {
    if (!('geolocation' in navigator)) {
      this.error.set("Ce téléphone ne donne pas sa position. Sans position, la photo ne peut pas servir de preuve.");
      return;
    }
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: Math.round(pos.coords.accuracy), at: pos.timestamp };
        const cur = this.fix();
        // Keep the most precise recent fix.
        if (!cur || next.accuracyM <= cur.accuracyM || next.at - cur.at > 60_000) this.fix.set(next);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          this.error.set("Autorise la localisation pour Batimboa dans les réglages du téléphone : elle prouve que la photo est prise sur le chantier.");
        }
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
  }

  private async startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.error.set("Ce navigateur n'a pas accès à la caméra. Ouvre Batimboa dans Chrome ou Safari.");
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      });
      const v = this.video()?.nativeElement;
      if (v) {
        v.srcObject = this.stream;
        await v.play().catch(() => undefined);
      }
      this.cameraOn.set(true);
    } catch {
      this.error.set("Autorise la caméra pour Batimboa dans les réglages du téléphone, puis reviens sur cette page.");
    }
  }

  private stopCamera() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.cameraOn.set(false);
  }

  async capture() {
    const v = this.video()?.nativeElement;
    if (!v || !v.videoWidth) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const capturedAt = new Date().toISOString();
      const scale = Math.min(1, MAX_SIDE / Math.max(v.videoWidth, v.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      canvas.getContext('2d')!.drawImage(v, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
      if (!blob) throw new Error('La photo n’a pas pu être enregistrée. Réessaie.');
      const fix = this.fix() ?? (await this.waitForFix());
      if (!fix) throw new Error('Position introuvable. Sors à découvert quelques secondes et reprends la photo.');
      this.photo.set({ blob, capturedAt, fix });
      this.previewUrl.set(URL.createObjectURL(blob));
      this.stopCamera();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  private waitForFix(): Promise<Fix | null> {
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: Math.round(pos.coords.accuracy), at: pos.timestamp }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
      );
    });
  }

  async retake() {
    URL.revokeObjectURL(this.previewUrl());
    this.previewUrl.set('');
    this.photo.set(null);
    await new Promise((r) => setTimeout(r));
    await this.startCamera();
  }

  async save() {
    const shot = this.photo();
    const step = this.step();
    const user = this.session.user();
    if (!shot || !step || !user) {
      this.error.set("Impossible d'identifier l'étape en cours. Ouvre le chantier une fois avec du réseau.");
      return;
    }
    this.busy.set(true);
    try {
      const key = await deviceKey(user.id);
      const challenge = this.answersChallenge ? this.challenge() : null;
      const fields = {
        sha256: await sha256Hex(shot.blob),
        capturedAt: shot.capturedAt,
        lat: shot.fix.lat,
        lng: shot.fix.lng,
        accuracyM: shot.fix.accuracyM,
        stepId: step.id,
        challengeId: challenge?.id ?? null,
      };
      await this.outbox.add({
        id: crypto.randomUUID(),
        userId: user.id,
        projectId: this.id(),
        photo: shot.blob,
        fields,
        signature: await sign(key.privateKey, fields),
        note: this.note.trim() || null,
        createdAt: new Date().toISOString(),
      });
      await this.router.navigate(['/chantiers', this.id()], { state: { photoSaved: true } });
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
