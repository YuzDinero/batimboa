import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { projectMembers, type ProjectRole } from '../database/schema.js';

/**
 * The single place that decides who may touch a project. Every project route
 * calls it, server side. A project the user may not see answers 404, never
 * 403, so its existence is not revealed.
 */
@Injectable()
export class ProjectAccess {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async require(userId: string, projectId: string, allowed: readonly ProjectRole[]): Promise<ProjectRole> {
    const [row] = await this.db
      .select({ role: projectMembers.role })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    if (!row || !allowed.includes(row.role)) {
      throw new NotFoundException('Chantier introuvable.');
    }
    return row.role;
  }
}
