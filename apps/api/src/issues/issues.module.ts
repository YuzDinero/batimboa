import { Module } from '@nestjs/common';
import { ProjectAccess } from '../projects/project-access.service.js';
import { IssuesController } from './issues.controller.js';
import { IssuesService } from './issues.service.js';

@Module({
  controllers: [IssuesController],
  providers: [IssuesService, ProjectAccess],
})
export class IssuesModule {}
