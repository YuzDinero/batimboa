import { Module } from '@nestjs/common';
import { ProjectAccess } from '../projects/project-access.service.js';
import { ProofsController } from './proofs.controller.js';
import { ProofsService } from './proofs.service.js';
import { PhotoStorage } from './storage.js';

@Module({
  controllers: [ProofsController],
  providers: [ProofsService, ProjectAccess, PhotoStorage],
})
export class ProofsModule {}
