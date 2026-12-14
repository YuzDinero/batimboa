import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';

/**
 * Photo storage. Local disk for now (STORAGE_DIR); swap for an EU S3 bucket in production.
 * Keys are generated server side (project id / proof id), never taken from the client.
 */
@Injectable()
export class PhotoStorage {
  private readonly root = resolve(process.env.STORAGE_DIR ?? './storage');

  async put(key: string, data: Buffer): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data, { flag: 'wx' });
  }

  get(key: string): Promise<Buffer> {
    return readFile(this.path(key));
  }

  private path(key: string) {
    if (!/^[0-9a-f-]+\/[0-9a-f-]+\.(jpg|webp)$/.test(key)) throw new Error('Bad storage key');
    return join(this.root, key);
  }
}
