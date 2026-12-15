import { Module } from '@nestjs/common';
import { ProjectAccess } from '../projects/project-access.service.js';
import { BillingController } from './billing.controller.js';
import { BillingService } from './billing.service.js';
import { stripeProvider } from './stripe.provider.js';

@Module({
  controllers: [BillingController],
  providers: [BillingService, ProjectAccess, stripeProvider],
})
export class BillingModule {}
