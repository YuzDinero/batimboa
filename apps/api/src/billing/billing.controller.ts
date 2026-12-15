import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, type RawBodyRequest } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { SkipThrottle, Throttle, hours } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { PLAN_IDS } from '../database/schema.js';
import { INTERVALS } from './plans.js';
import { BillingService } from './billing.service.js';

const id = z.uuid();
const checkoutSchema = z.object({ plan: z.enum(PLAN_IDS), interval: z.enum(INTERVALS) });
const referralSchema = z.object({ code: z.string().trim().min(4).max(20) });

@Controller()
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Get('plans')
  plans() {
    return this.billing.plans();
  }

  @Get('projects/:id/billing')
  status(@CurrentUser('id') userId: string, @Param('id', { schema: id }) pid: string) {
    return this.billing.projectBilling(userId, pid);
  }

  @Post('projects/:id/billing/checkout')
  @Throttle({ default: { limit: 20, ttl: hours(1) } })
  checkout(@CurrentUser('id') userId: string, @Param('id', { schema: id }) pid: string, @Body({ schema: checkoutSchema }) b: z.infer<typeof checkoutSchema>) {
    return this.billing.checkout(userId, pid, b.plan, b.interval);
  }

  @Post('projects/:id/billing/simulation/stop')
  @HttpCode(204)
  stopSimulation(@CurrentUser('id') userId: string, @Param('id', { schema: id }) pid: string) {
    return this.billing.stopSimulation(userId, pid);
  }

  @Post('projects/:id/billing/portal')
  portal(@CurrentUser('id') userId: string, @Param('id', { schema: id }) pid: string) {
    return this.billing.portal(userId, pid);
  }

  /** Called by Stripe only; trusted because of its signature, not because of who calls. */
  @Public()
  @SkipThrottle()
  @Post('billing/webhook')
  @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature: string | undefined) {
    return this.billing.webhook(req.rawBody, signature);
  }

  @Get('referral')
  referral(@CurrentUser('id') userId: string) {
    return this.billing.referral(userId);
  }

  @Post('referral')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: hours(1) } })
  apply(@CurrentUser('id') userId: string, @Body({ schema: referralSchema }) b: z.infer<typeof referralSchema>) {
    return this.billing.applyReferral(userId, b.code);
  }
}
