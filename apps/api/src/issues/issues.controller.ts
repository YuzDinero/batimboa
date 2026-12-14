import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { z } from 'zod';
import { ISSUE_KINDS } from '../database/schema.js';
import { IssuesService } from './issues.service.js';

const id = z.uuid();
const createSchema = z.object({ stepId: z.uuid(), kind: z.enum(ISSUE_KINDS), description: z.string().trim().min(5).max(1000) });
const answerSchema = z.object({
  answer: z.string().trim().min(5).max(1000),
  newDate: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullish(),
});

@Controller('projects/:id/issues')
export class IssuesController {
  constructor(private readonly issues: IssuesService) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Param('id', { schema: id }) pid: string, @Body({ schema: createSchema }) b: z.infer<typeof createSchema>) {
    return this.issues.create(userId, pid, b);
  }

  @Get()
  list(@CurrentUser('id') userId: string, @Param('id', { schema: id }) pid: string) {
    return this.issues.list(userId, pid);
  }

  @Post(':issueId/answer')
  @HttpCode(204)
  answer(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) pid: string,
    @Param('issueId', { schema: id }) issueId: string,
    @Body({ schema: answerSchema }) b: z.infer<typeof answerSchema>,
  ) {
    return this.issues.answer(userId, pid, issueId, b);
  }

  @Post(':issueId/resolve')
  @HttpCode(204)
  resolve(@CurrentUser('id') userId: string, @Param('id', { schema: id }) pid: string, @Param('issueId', { schema: id }) issueId: string) {
    return this.issues.resolve(userId, pid, issueId);
  }
}
