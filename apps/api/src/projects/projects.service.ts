import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { effectivePlan } from '../billing/plans.js';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, gt, inArray, isNull, max, ne, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { invites, issues, projectMembers, projects, proofs, steps, users, type ProjectRole } from '../database/schema.js';
import { hashCode, newInviteCode, newProjectCode } from './codes.js';
import { estimate } from './estimate.js';
import { ProjectAccess } from './project-access.service.js';
import type { CreateProjectDto, UpdateStepDto } from './projects.schemas.js';

const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

@Injectable()
export class ProjectsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly access: ProjectAccess,
  ) {}

  async listMine(userId: string) {
    return this.db
      .select({ id: projects.id, code: projects.code, name: projects.name, city: projects.city, role: projectMembers.role })
      .from(projectMembers)
      .innerJoin(projects, eq(projects.id, projectMembers.projectId))
      .where(eq(projectMembers.userId, userId))
      .orderBy(asc(projects.createdAt));
  }

  async create(userId: string, dto: CreateProjectDto) {
    const est = estimate(dto.surfaceM2, dto.city, dto.finish);
    return this.db.transaction(async (tx) => {
      const id = randomUUID();
      const code = await this.freeProjectCode(tx);
      await tx.insert(projects).values({ id, code, ...dto });
      await tx.insert(projectMembers).values({ projectId: id, userId, role: 'owner' });
      await tx.insert(steps).values(
        est.steps.map((s, i) => ({
          id: randomUUID(),
          projectId: id,
          position: i + 1,
          name: s.name,
          // Midpoint of the estimate, rounded to 10 €: a starting point the owner edits.
          amountCents: Math.round((s.lowEurCents + s.highEurCents) / 2 / 1000) * 1000,
        })),
      );
      return { id, code };
    });
  }

  async get(userId: string, projectId: string) {
    const role = await this.access.require(userId, projectId, ['owner', 'chef']);
    const [project] = await this.db.select().from(projects).where(eq(projects.id, projectId));
    const stepRows = await this.db.select().from(steps).where(eq(steps.projectId, projectId)).orderBy(asc(steps.position));
    const members = await this.db
      .select({ userId: users.id, displayName: users.displayName, role: projectMembers.role })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, projectId));
    const current = stepRows.find((s) => s.status !== 'validated');
    const [last] = await this.db.select({ at: max(proofs.capturedAt) }).from(proofs).where(eq(proofs.projectId, projectId));
    return {
      ...project,
      // Exact site coordinates stay on the server, like the photos' ones.
      siteLat: undefined,
      siteLng: undefined,
      siteSet: project.siteLat != null,
      role,
      lastProofAt: last?.at ?? null,
      currentStepId: current?.id ?? null,
      // A chef sees the steps and their amounts (he quotes them), but not the other members' accounts.
      members: role === 'owner' ? members : members.filter((m) => m.role === 'chef'),
      steps: stepRows.map((s) => ({
        id: s.id,
        position: s.position,
        name: s.name,
        amountCents: s.amountCents,
        plannedFor: s.plannedFor,
        status: s.status,
        submittedAt: s.submittedAt,
        validatedAt: s.validatedAt,
      })),
    };
  }

  async updateStep(userId: string, projectId: string, stepId: string, dto: UpdateStepDto) {
    await this.access.require(userId, projectId, ['owner']);
    const updated = await this.db
      .update(steps)
      .set(dto)
      .where(and(eq(steps.id, stepId), eq(steps.projectId, projectId), ne(steps.status, 'validated')))
      .returning({ id: steps.id });
    if (!updated.length) {
      throw new ConflictException('Étape introuvable ou déjà validée.');
    }
  }

  /** The chef says the current step is done. Only the first unvalidated step can be submitted. */
  async submitStep(userId: string, projectId: string, stepId: string) {
    await this.access.require(userId, projectId, ['chef', 'owner']);
    const current = await this.currentStep(projectId);
    if (current?.id !== stepId) {
      throw new ConflictException("Ce n'est pas l'étape en cours.");
    }
    const [proof] = await this.db.select({ id: proofs.id }).from(proofs).where(eq(proofs.stepId, stepId)).limit(1);
    if (!proof) {
      throw new ConflictException("Ajoute au moins une photo de l'étape avant de la déclarer terminée.");
    }
    await this.db
      .update(steps)
      .set({ status: 'submitted', submittedAt: new Date() })
      .where(and(eq(steps.id, stepId), eq(steps.status, 'todo')));
  }

  /** The owner validates a submitted step. Conditional update: two clicks validate once. */
  async validateStep(userId: string, projectId: string, stepId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const [defect] = await this.db
      .select({ id: issues.id })
      .from(issues)
      .where(and(eq(issues.stepId, stepId), eq(issues.kind, 'malfacon'), inArray(issues.status, ['open', 'answered'])))
      .limit(1);
    if (defect) {
      throw new ConflictException('Une malfaçon est signalée sur cette étape. Marque-la comme réglée avant de valider.');
    }
    const done = await this.db
      .update(steps)
      .set({ status: 'validated', validatedAt: new Date(), validatedBy: userId })
      .where(and(eq(steps.id, stepId), eq(steps.projectId, projectId), eq(steps.status, 'submitted')))
      .returning({ id: steps.id });
    if (!done.length) {
      throw new ConflictException("L'étape doit d'abord être déclarée terminée par le chef de chantier.");
    }
  }

  /** Undo a validation, as long as the next step has not moved on. */
  async reopenStep(userId: string, projectId: string, stepId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const [step] = await this.db.select().from(steps).where(and(eq(steps.id, stepId), eq(steps.projectId, projectId)));
    if (!step || step.status !== 'validated') throw new NotFoundException('Étape introuvable.');
    const [next] = await this.db
      .select()
      .from(steps)
      .where(and(eq(steps.projectId, projectId), eq(steps.position, step.position + 1)));
    if (next && next.status !== 'todo') {
      throw new ConflictException("L'étape suivante a déjà avancé.");
    }
    await this.db
      .update(steps)
      .set({ status: 'submitted', validatedAt: null, validatedBy: null })
      .where(and(eq(steps.id, stepId), eq(steps.status, 'validated')));
  }

  // --- Invitations -------------------------------------------------------

  /** Creates a new single-use code and revokes the previous unused ones. The code is shown once. */
  /** Chefs are included in the owner's plan: no plan, no chef; each plan has a number of chefs. */
  private async checkChefSlot(db: Pick<NodePgDatabase, 'select'>, projectId: string, forChef: boolean, extra: number) {
    const [p] = await db.select({ plan: projects.plan, subscriptionStatus: projects.subscriptionStatus }).from(projects).where(eq(projects.id, projectId));
    const plan = effectivePlan(p);
    if (!plan) {
      throw new HttpException(
        forChef ? 'Le propriétaire doit d’abord activer son abonnement. Préviens-le, puis réessaie avec le même code.' : 'Choisis une formule pour inviter ton chef de chantier.',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.role, 'chef')));
    if (n + extra > plan.chefLimit) {
      throw new ConflictException(
        forChef
          ? 'Ce chantier a déjà tous les chefs prévus par la formule du propriétaire.'
          : `Ta formule ${plan.name} inclut ${plan.chefLimit === 1 ? '1 chef' : plan.chefLimit + ' chefs'}. Passe à une formule supérieure pour en ajouter.`,
      );
    }
  }

  async createInvite(userId: string, projectId: string) {
    await this.access.require(userId, projectId, ['owner']);
    await this.checkChefSlot(this.db, projectId, false, 1);
    const [project] = await this.db.select({ code: projects.code }).from(projects).where(eq(projects.id, projectId));
    const code = newInviteCode(project.code);
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    await this.db.transaction(async (tx) => {
      await tx
        .update(invites)
        .set({ revokedAt: new Date() })
        .where(and(eq(invites.projectId, projectId), isNull(invites.usedAt), isNull(invites.revokedAt)));
      await tx.insert(invites).values({
        id: randomUUID(),
        projectId,
        codeHash: hashCode(code),
        codeHint: code.slice(-4),
        createdBy: userId,
        expiresAt,
      });
    });
    return { code, expiresAt };
  }

  /** Any signed-in user redeems a code and becomes the project's chef. Free for them. */
  async join(userId: string, code: string) {
    const now = new Date();
    return this.db.transaction(async (tx) => {
      // Conditional update: a code is used once, even by two people at the same moment.
      const [invite] = await tx
        .update(invites)
        .set({ usedBy: userId, usedAt: now })
        .where(
          and(
            eq(invites.codeHash, hashCode(code)),
            isNull(invites.usedAt),
            isNull(invites.revokedAt),
            gt(invites.expiresAt, now),
          ),
        )
        .returning({ projectId: invites.projectId });
      if (!invite) {
        throw new BadRequestException('Code invalide ou expiré. Demande un nouveau code au propriétaire.');
      }
      const inserted = await tx
        .insert(projectMembers)
        .values({ projectId: invite.projectId, userId, role: 'chef' })
        .onConflictDoNothing()
        .returning({ role: projectMembers.role });
      if (!inserted.length) {
        throw new ConflictException('Tu fais déjà partie de ce chantier.');
      }
      // Counted after the insert, inside the transaction: the plan's limit holds even for two codes redeemed at once.
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, invite.projectId)).for('update');
      await this.checkChefSlot(tx, invite.projectId, true, 0);
      return { projectId: invite.projectId };
    });
  }

  async removeMember(userId: string, projectId: string, memberId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const removed = await this.db
      .delete(projectMembers)
      .where(
        and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, memberId), eq(projectMembers.role, 'chef')),
      )
      .returning({ userId: projectMembers.userId });
    if (!removed.length) throw new NotFoundException('Membre introuvable.');
  }

  private async currentStep(projectId: string) {
    const [row] = await this.db
      .select()
      .from(steps)
      .where(and(eq(steps.projectId, projectId), ne(steps.status, 'validated')))
      .orderBy(asc(steps.position))
      .limit(1);
    return row;
  }

  private async freeProjectCode(tx: Pick<NodePgDatabase, 'select'>): Promise<string> {
    for (let i = 0; i < 20; i++) {
      const code = newProjectCode();
      const taken = await tx.select({ n: sql`1` }).from(projects).where(eq(projects.code, code));
      if (!taken.length) return code;
    }
    // Two-letter prefix once the short space is crowded.
    return `${newProjectCode()}${newProjectCode().slice(0, 1)}`;
  }
}

export type { ProjectRole };
