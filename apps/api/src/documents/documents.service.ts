import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { projectDocuments as docs, type DocumentKind } from '../database/schema.js';
import { ProjectAccess } from '../projects/project-access.service.js';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export interface Attachment {
  buffer: Buffer;
  originalname: string;
}

const metadata = { id: docs.id, kind: docs.kind, name: docs.name, bytes: docs.bytes, createdAt: docs.createdAt };

// Only identify the file format. No document review or verification status.
function fileType(data: Buffer) {
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  throw new BadRequestException('Choisis un fichier PDF, JPEG ou PNG.');
}

@Injectable()
export class DocumentsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly access: ProjectAccess,
  ) {}

  async list(userId: string, projectId: string) {
    await this.access.require(userId, projectId, ['owner']);
    return this.db.select(metadata).from(docs).where(eq(docs.projectId, projectId)).orderBy(asc(docs.createdAt));
  }

  async add(userId: string, projectId: string, kind: DocumentKind, file: Attachment | undefined) {
    await this.access.require(userId, projectId, ['owner']);
    if (!file?.buffer?.length) throw new BadRequestException('Le fichier est vide ou manquant.');
    const bytes = file.buffer.length;
    if (bytes > MAX_DOCUMENT_BYTES) throw new PayloadTooLargeException('Le fichier dépasse 10 Mo.');
    const mime = fileType(file.buffer);
    const name = file.originalname.normalize().replace(/[\p{Cc}\p{Cf}/\\]/gu, '').trim().slice(0, 200) || kind;
    const [saved] = await this.db.insert(docs)
      .values({ id: randomUUID(), projectId, kind, name, mime, bytes, content: file.buffer })
      .returning(metadata);
    return saved;
  }

  async download(userId: string, projectId: string, documentId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const [file] = await this.db.select({ kind: docs.kind, mime: docs.mime, data: docs.content })
      .from(docs).where(and(eq(docs.projectId, projectId), eq(docs.id, documentId)));
    if (!file) throw new NotFoundException('Document introuvable.');
    const extension = file.mime === 'application/pdf' ? 'pdf' : file.mime === 'image/png' ? 'png' : 'jpg';
    return { data: file.data, mime: file.mime, filename: `${file.kind}-${documentId.slice(0, 8)}.${extension}` };
  }

  async remove(userId: string, projectId: string, documentId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const [removed] = await this.db.delete(docs)
      .where(and(eq(docs.projectId, projectId), eq(docs.id, documentId))).returning({ id: docs.id });
    if (!removed) throw new NotFoundException('Document introuvable.');
  }
}
