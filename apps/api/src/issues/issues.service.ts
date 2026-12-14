import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { issues, steps, type IssueKind } from '../database/schema.js';
import { ProjectAccess } from '../projects/project-access.service.js';

const MAX_OPEN_PER_PROJECT = 20;

/**
 * Delays and bad work. The owner asks in writing, the chef answers in writing,
 * the owner closes it. Everything stays in the project record.
 */
@Injectable()
export class IssuesService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly access: ProjectAccess,
  ) {}

  async create(userId: string, projectId: string, dto: { stepId: string; kind: IssueKind; description: string }) {
    await this.access.require(userId, projectId, ['owner']);
    const [step] = await this.db.select({ status: steps.status }).from(steps).where(and(eq(steps.id, dto.stepId), eq(steps.projectId, projectId)));
    if (!step) throw new NotFoundException('Étape introuvable.');
    const [{ n }] = await this.db
      .select({ n: count() })
      .from(issues)
      .where(and(eq(issues.projectId, projectId), inArray(issues.status, ['open', 'answered'])));
    if (n >= MAX_OPEN_PER_PROJECT) throw new ConflictException('Trop de problèmes ouverts. Règle d’abord ceux en cours.');
    const id = randomUUID();
    await this.db.insert(issues).values({ id, projectId, stepId: dto.stepId, kind: dto.kind, description: dto.description, createdBy: userId });
    return { id };
  }

  async list(userId: string, projectId: string) {
    await this.access.require(userId, projectId, ['owner', 'chef']);
    return this.db
      .select({
        id: issues.id, stepId: issues.stepId, kind: issues.kind, description: issues.description, status: issues.status,
        createdAt: issues.createdAt, answer: issues.answer, newDate: issues.newDate, answeredAt: issues.answeredAt, resolvedAt: issues.resolvedAt,
      })
      .from(issues)
      .where(eq(issues.projectId, projectId))
      .orderBy(desc(issues.createdAt));
  }

  /** The chef answers (or corrects his answer) while the issue is not closed. */
  async answer(userId: string, projectId: string, issueId: string, dto: { answer: string; newDate?: string | null }) {
    await this.access.require(userId, projectId, ['chef']);
    const done = await this.db
      .update(issues)
      .set({ answer: dto.answer, newDate: dto.newDate ?? null, answeredBy: userId, answeredAt: new Date(), status: 'answered' })
      .where(and(eq(issues.id, issueId), eq(issues.projectId, projectId), inArray(issues.status, ['open', 'answered'])))
      .returning({ id: issues.id });
    if (!done.length) throw new ConflictException('Ce problème est déjà réglé.');
  }

  async resolve(userId: string, projectId: string, issueId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const done = await this.db
      .update(issues)
      .set({ status: 'resolved', resolvedAt: new Date() })
      .where(and(eq(issues.id, issueId), eq(issues.projectId, projectId), inArray(issues.status, ['open', 'answered'])))
      .returning({ id: issues.id });
    if (!done.length) throw new ConflictException('Ce problème est déjà réglé.');
  }
}
