import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { MAX_PHOTO_BYTES, ProofsService, type ProofMeta } from './proofs.service.js';

const id = z.uuid();
const deviceSchema = z.object({ publicKeyJwk: z.record(z.string(), z.unknown()) });
const challengeSchema = z.object({ stepId: z.uuid(), instruction: z.string().trim().min(3).max(200) });
const metaSchema = z.object({
  stepId: z.uuid(),
  capturedAt: z.iso.datetime(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000),
  deviceId: z.uuid(),
  signature: z.string().min(40).max(200),
  challengeId: z.uuid().nullish(),
  note: z.string().trim().max(500).nullish(),
});

@Controller()
export class ProofsController {
  constructor(private readonly proofs: ProofsService) {}

  @Post('devices')
  registerDevice(@CurrentUser('id') userId: string, @Body({ schema: deviceSchema }) body: z.infer<typeof deviceSchema>) {
    return this.proofs.registerDevice(userId, body.publicKeyJwk);
  }

  @Post('projects/:id/challenges')
  createChallenge(@CurrentUser('id') userId: string, @Param('id', { schema: id }) projectId: string, @Body({ schema: challengeSchema }) b: z.infer<typeof challengeSchema>) {
    return this.proofs.createChallenge(userId, projectId, b.stepId, b.instruction);
  }

  @Get('projects/:id/challenges')
  challenges(@CurrentUser('id') userId: string, @Param('id', { schema: id }) projectId: string) {
    return this.proofs.activeChallenges(userId, projectId);
  }

  @Post('projects/:id/proofs')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 2 } }))
  upload(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @UploadedFile() file: { buffer: Buffer; size: number } | undefined,
    @Body('meta') rawMeta: string,
  ) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawMeta);
    } catch {
      throw new BadRequestException('Informations de la photo manquantes.');
    }
    const meta = metaSchema.safeParse(parsed);
    if (!meta.success) throw new BadRequestException('Informations de la photo invalides.');
    return this.proofs.upload(userId, projectId, meta.data as ProofMeta, file);
  }

  @Get('projects/:id/proofs')
  list(@CurrentUser('id') userId: string, @Param('id', { schema: id }) projectId: string) {
    return this.proofs.list(userId, projectId);
  }

  @Get('projects/:id/proofs/:proofId/image')
  @Header('Cache-Control', 'private, no-store')
  async image(@CurrentUser('id') userId: string, @Param('id', { schema: id }) projectId: string, @Param('proofId', { schema: id }) proofId: string) {
    const { mime, data } = await this.proofs.image(userId, projectId, proofId);
    return new StreamableFile(data, { type: mime });
  }

  @Post('projects/:id/proofs/:proofId/site')
  @HttpCode(204)
  setSite(@CurrentUser('id') userId: string, @Param('id', { schema: id }) projectId: string, @Param('proofId', { schema: id }) proofId: string) {
    return this.proofs.setSiteFromProof(userId, projectId, proofId);
  }
}
