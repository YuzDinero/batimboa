import { Controller, Delete, Get, Header, HttpCode, Param, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { DOCUMENT_KINDS, type DocumentKind } from '../database/schema.js';
import { DocumentsService, MAX_DOCUMENT_BYTES, type Attachment } from './documents.service.js';

const id = z.uuid();

@Controller('projects/:id/documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser('id') userId: string, @Param('id', { schema: id }) projectId: string) {
    return this.documents.list(userId, projectId);
  }

  @Post(':kind')
  @UseInterceptors(FileInterceptor('file', {
    defParamCharset: 'utf8',
    limits: { fileSize: MAX_DOCUMENT_BYTES + 1, files: 1, fields: 0 },
  }))
  add(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @Param('kind', { schema: z.enum(DOCUMENT_KINDS) }) kind: DocumentKind,
    @UploadedFile() file: Attachment | undefined,
  ) {
    return this.documents.add(userId, projectId, kind, file);
  }

  @Get(':documentId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @Param('documentId', { schema: id }) documentId: string,
  ) {
    const file = await this.documents.download(userId, projectId, documentId);
    return new StreamableFile(file.data, { type: file.mime, disposition: `attachment; filename="${file.filename}"` });
  }

  @Delete(':documentId')
  @HttpCode(204)
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @Param('documentId', { schema: id }) documentId: string,
  ) {
    return this.documents.remove(userId, projectId, documentId);
  }
}
