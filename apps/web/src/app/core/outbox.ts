import { Injectable, computed, inject, signal } from '@angular/core';
import { Api, ApiError } from './api';
import { idb } from './idb';
import { deviceKey, setDeviceId, type SignedFields } from './proof-signing';

/** A photo signed on the phone and waiting to reach the server. Survives app restarts and lost network. */
export interface OutboxItem {
  id: string;
  userId: string;
  projectId: string;
  photo: Blob;
  fields: SignedFields;
  signature: string;
  note: string | null;
  createdAt: string;
  /** Set when the server refused the photo for good; the user decides to delete it. */
  error?: string;
}

@Injectable({ providedIn: 'root' })
export class Outbox {
  private api = inject(Api);
  readonly items = signal<OutboxItem[]>([]);
  readonly sending = signal(false);
  readonly pending = computed(() => this.items().filter((i) => !i.error));
  readonly failed = computed(() => this.items().filter((i) => i.error));
  /** Increments after each photo that reaches the server, so pages can reload their list. */
  readonly delivered = signal(0);
  private flushing: Promise<void> | null = null;
  private started = false;

  /** Called once the user is known: retries now, when the network comes back, and when the app returns to the foreground. */
  start(userId: string) {
    if (this.started) return;
    this.started = true;
    const retry = () => void this.flush(userId);
    addEventListener('online', retry);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retry(); });
    setInterval(() => { if (this.pending().length) retry(); }, 60_000);
    retry();
  }

  async add(item: OutboxItem) {
    await idb.put('outbox', item);
    await this.refresh();
    void this.flush(item.userId);
  }

  async remove(id: string) {
    await idb.delete('outbox', id);
    await this.refresh();
  }

  async refresh() {
    const all = await idb.all<OutboxItem>('outbox');
    this.items.set(all.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  }

  flush(userId: string): Promise<void> {
    this.flushing ??= this.doFlush(userId).finally(() => { this.flushing = null; this.sending.set(false); });
    return this.flushing;
  }

  private async doFlush(userId: string) {
    await this.refresh();
    const queue = this.items().filter((i) => i.userId === userId && !i.error);
    if (!queue.length || !navigator.onLine) return;
    this.sending.set(true);
    for (const item of queue) {
      const outcome = await this.send(userId, item);
      if (outcome === 'offline') break;
    }
    await this.refresh();
  }

  private async send(userId: string, item: OutboxItem, retried = false): Promise<'ok' | 'offline' | 'failed'> {
    let deviceId: string;
    try {
      deviceId = await this.ensureDevice(userId);
    } catch (e) {
      return e instanceof ApiError && e.status !== 0 ? 'failed' : 'offline';
    }
    const meta = { ...item.fields, deviceId, signature: item.signature, note: item.note };
    try {
      await this.api.uploadProof(item.projectId, item.photo, meta);
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 0 || err.status >= 500 || err.status === 429) return 'offline';
      // The server already has it: an earlier attempt arrived but its answer was lost.
      if (err.status !== 409) {
        if (err.status === 400 && /Appareil inconnu/.test(err.message) && !retried) {
          await setDeviceId(userId, null);
          return this.send(userId, item, true);
        }
        await idb.put('outbox', { ...item, error: err.message });
        return 'failed';
      }
    }
    await idb.delete('outbox', item.id);
    this.delivered.update((n) => n + 1);
    return 'ok';
  }

  private async ensureDevice(userId: string): Promise<string> {
    const key = await deviceKey(userId);
    if (key.deviceId) return key.deviceId;
    const { deviceId } = await this.api.registerDevice(key.publicJwk);
    await setDeviceId(userId, deviceId);
    return deviceId;
  }
}
