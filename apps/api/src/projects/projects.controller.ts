import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Throttle, hours } from '@nestjs/throttler';
import { z } from 'zod';
import { estimate } from './estimate.js';
import {
  createProjectSchema,
  estimateQuerySchema,
  joinSchema,
  updateStepSchema,
  type CreateProjectDto,
  type EstimateQuery,
  type JoinDto,
  type UpdateStepDto,
} from './projects.schemas.js';
import { ProjectsService } from './projects.service.js';

const id = z.uuid();

@Controller()
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Public()
  @Get('estimate')
  estimate(@Query({ schema: estimateQuerySchema }) q: EstimateQuery) {
    return estimate(q.surface, q.city, q.finish);
  }

  @Get('projects')
  list(@CurrentUser('id') userId: string) {
    return this.projects.listMine(userId);
  }

  @Post('projects')
  create(@CurrentUser('id') userId: string, @Body({ schema: createProjectSchema }) dto: CreateProjectDto) {
    return this.projects.create(userId, dto);
  }

  @Get('projects/:id')
  get(@CurrentUser('id') userId: string, @Param('id', { schema: id }) projectId: string) {
    return this.projects.get(userId, projectId);
  }

  @Patch('projects/:id/steps/:stepId')
  @HttpCode(204)
  updateStep(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @Param('stepId', { schema: id }) stepId: string,
    @Body({ schema: updateStepSchema }) dto: UpdateStepDto,
  ) {
    return this.projects.updateStep(userId, projectId, stepId, dto);
  }

  @Post('projects/:id/steps/:stepId/submit')
  @HttpCode(204)
  submit(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @Param('stepId', { schema: id }) stepId: string,
  ) {
    return this.projects.submitStep(userId, projectId, stepId);
  }

  @Post('projects/:id/steps/:stepId/validate')
  @HttpCode(204)
  validate(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @Param('stepId', { schema: id }) stepId: string,
  ) {
    return this.projects.validateStep(userId, projectId, stepId);
  }

  @Post('projects/:id/steps/:stepId/reopen')
  @HttpCode(204)
  reopen(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @Param('stepId', { schema: id }) stepId: string,
  ) {
    return this.projects.reopenStep(userId, projectId, stepId);
  }

  @Post('projects/:id/invites')
  createInvite(@CurrentUser('id') userId: string, @Param('id', { schema: id }) projectId: string) {
    return this.projects.createInvite(userId, projectId);
  }

  @Delete('projects/:id/members/:userId')
  @HttpCode(204)
  removeMember(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: id }) projectId: string,
    @Param('userId', { schema: id }) memberId: string,
  ) {
    return this.projects.removeMember(userId, projectId, memberId);
  }

  // Codes are guessable only by brute force: keep the rate low.
  @Throttle({ default: { limit: 10, ttl: hours(1) } })
  @Post('join')
  join(@CurrentUser('id') userId: string, @Body({ schema: joinSchema }) dto: JoinDto) {
    return this.projects.join(userId, dto.code);
  }
}
