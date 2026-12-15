import { randomInt, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, eq, gte, isNotNull, isNull, like } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type Stripe from 'stripe';
import { projectMembers, projects, referralRewards, stripeEvents, users, type PlanId } from '../database/schema.js';
import { ProjectAccess } from '../projects/project-access.service.js';
import { effectivePlan, lookupKey, MONTHS, parseLookupKey, PLANS, REFERRAL_CREDIT_CENTS, REFERRER_YEARLY_CAP, simulationOn, type Interval } from './plans.js';
import { STRIPE } from './stripe.provider.js';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ENDED = new Set(['canceled', 'incomplete_expired']);

/**
 * Subscriptions live in Stripe; Batimboa keeps a copy per project, written only by signed webhooks.
 * Card data never touches our servers: payment happens on Stripe Checkout.
 */
@Injectable()
export class BillingService {
  private readonly log = new Logger(BillingService.name);

  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly access: ProjectAccess,
    @Inject(STRIPE) private readonly stripe: Stripe | null,
  ) {}

  private client(): Stripe {
    if (!this.stripe) throw new ServiceUnavailableException('Le paiement n’est pas encore activé. Réessaie plus tard.');
    return this.stripe;
  }

  private appUrl(path: string) {
    const base = (process.env.APP_URL ?? process.env.WEB_ORIGIN ?? 'http://localhost:4200').replace(/\/$/, '');
    return `${base}${path}`;
  }

  plans() {
    return PLANS;
  }

  async projectBilling(userId: string, projectId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const [p] = await this.db.select().from(projects).where(eq(projects.id, projectId));
    const plan = effectivePlan(p);
    return {
      plan: plan?.id ?? null,
      interval: p.billingInterval,
      status: p.subscriptionStatus,
      currentPeriodEnd: p.currentPeriodEnd,
      cancelAtPeriodEnd: p.cancelAtPeriodEnd,
      chefLimit: plan?.chefLimit ?? 0,
      paymentsEnabled: !!this.stripe || simulationOn(),
      simulation: !this.stripe && simulationOn(),
      simulated: !!p.stripeSubscriptionId?.startsWith('sim_'),
    };
  }

  async checkout(userId: string, projectId: string, plan: PlanId, interval: Interval) {
    await this.access.require(userId, projectId, ['owner']);
    const [p] = await this.db.select().from(projects).where(eq(projects.id, projectId));
    if (p.stripeSubscriptionId && p.subscriptionStatus && !ENDED.has(p.subscriptionStatus)) {
      throw new ConflictException('Ce chantier a déjà une formule. Change-la depuis « Gérer mon abonnement ».');
    }
    if (!this.stripe && simulationOn()) return this.simulate(projectId, plan, interval);
    const stripe = this.client();
    const prices = await stripe.prices.list({ lookup_keys: [lookupKey(plan, interval)], active: true, limit: 1 });
    const price = prices.data[0];
    if (!price) {
      this.log.error(`Missing Stripe price ${lookupKey(plan, interval)}`);
      throw new ServiceUnavailableException('Cette formule n’est pas encore disponible.');
    }
    const customer = await this.ensureCustomer(userId);
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      line_items: [{ price: price.id, quantity: 1 }],
      client_reference_id: projectId,
      metadata: { projectId },
      subscription_data: { metadata: { projectId } },
      locale: 'fr',
      ...(process.env.STRIPE_AUTOMATIC_TAX === '1' ? { automatic_tax: { enabled: true }, customer_update: { address: 'auto' as const } } : {}),
      success_url: this.appUrl(`/chantiers/${projectId}/abonnement?paye=1`),
      cancel_url: this.appUrl(`/chantiers/${projectId}/abonnement`),
    });
    if (!session.url) throw new ServiceUnavailableException('Le paiement n’a pas pu démarrer. Réessaie.');
    return { url: session.url };
  }

  /** Activates the plan at once, as if Stripe had confirmed the payment. Only when simulation is on. */
  private async simulate(projectId: string, plan: PlanId, interval: Interval) {
    const end = new Date();
    end.setMonth(end.getMonth() + MONTHS[interval]);
    await this.db
      .update(projects)
      .set({ plan, billingInterval: interval, subscriptionStatus: 'active', stripeSubscriptionId: `sim_${randomUUID()}`, currentPeriodEnd: end, cancelAtPeriodEnd: false })
      .where(eq(projects.id, projectId));
    return { url: this.appUrl(`/chantiers/${projectId}/abonnement?paye=1`) };
  }

  async stopSimulation(userId: string, projectId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const done = await this.db
      .update(projects)
      .set({ plan: null, billingInterval: null, subscriptionStatus: null, stripeSubscriptionId: null, currentPeriodEnd: null, cancelAtPeriodEnd: false })
      .where(and(eq(projects.id, projectId), like(projects.stripeSubscriptionId, 'sim\\_%')))
      .returning({ id: projects.id });
    if (!done.length) throw new ConflictException('Aucune simulation en cours sur ce chantier.');
  }

  /** Stripe's own page to change plan, update the card, download invoices or stop. */
  async portal(userId: string, projectId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const stripe = this.client();
    const [u] = await this.db.select({ c: users.stripeCustomerId }).from(users).where(eq(users.id, userId));
    if (!u?.c) throw new NotFoundException('Aucun abonnement à gérer.');
    const session = await stripe.billingPortal.sessions.create({
      customer: u.c,
      locale: 'fr',
      ...(process.env.STRIPE_PORTAL_CONFIGURATION ? { configuration: process.env.STRIPE_PORTAL_CONFIGURATION } : {}),
      return_url: this.appUrl(`/chantiers/${projectId}/abonnement`) });
    return { url: session.url };
  }

  async ensureCustomer(userId: string): Promise<string> {
    const stripe = this.client();
    const [u] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!u) throw new NotFoundException('Compte introuvable.');
    if (u.stripeCustomerId) return u.stripeCustomerId;
    const customer = await stripe.customers.create(
      { email: u.email, name: u.displayName, metadata: { userId } },
      { idempotencyKey: `customer-${userId}` },
    );
    await this.db.update(users).set({ stripeCustomerId: customer.id }).where(and(eq(users.id, userId), isNull(users.stripeCustomerId)));
    const [again] = await this.db.select({ c: users.stripeCustomerId }).from(users).where(eq(users.id, userId));
    return again.c!;
  }

  // --- Webhooks --------------------------------------------------------------

  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    const stripe = this.client();
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) throw new ServiceUnavailableException('Webhook not configured');
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(raw ?? Buffer.alloc(0), signature ?? '', secret);
    } catch {
      throw new BadRequestException('Invalid signature');
    }
    const [seen] = await this.db.select({ id: stripeEvents.id }).from(stripeEvents).where(eq(stripeEvents.id, event.id));
    if (seen) return { received: true };

    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await this.syncSubscription(event.data.object.id);
        break;
      case 'invoice.paid':
        await this.rewardReferral(event.data.object);
        break;
    }
    // Recorded last: if handling failed, Stripe retries and we run it again (each step is idempotent).
    await this.db.insert(stripeEvents).values({ id: event.id, type: event.type }).onConflictDoNothing();
    return { received: true };
  }

  /** Always re-reads the subscription, so events arriving out of order can't write stale state. */
  private async syncSubscription(subscriptionId: string) {
    const sub = await this.client().subscriptions.retrieve(subscriptionId);
    const projectId = sub.metadata?.projectId;
    if (!projectId) return;
    const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
    const [owner] = await this.db
      .select({ customer: users.stripeCustomerId })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.role, 'owner')));
    if (!owner || owner.customer !== customerId) {
      this.log.warn(`Subscription ${sub.id} does not belong to project ${projectId}'s owner`);
      return;
    }
    const [p] = await this.db.select({ sub: projects.stripeSubscriptionId }).from(projects).where(eq(projects.id, projectId));
    if (p.sub && p.sub !== sub.id && !ENDED.has(sub.status)) {
      // A second live subscription for the same project should not exist; keep the first and flag it.
      this.log.error(`Project ${projectId} already has subscription ${p.sub}, ignoring ${sub.id}`);
      return;
    }
    if (ENDED.has(sub.status)) {
      if (p.sub && p.sub !== sub.id) return;
      await this.db
        .update(projects)
        .set({ plan: null, billingInterval: null, subscriptionStatus: sub.status, stripeSubscriptionId: null, currentPeriodEnd: null, cancelAtPeriodEnd: false })
        .where(eq(projects.id, projectId));
      return;
    }
    const item = sub.items.data[0];
    const parsed = parseLookupKey(item?.price.lookup_key);
    if (!parsed) {
      this.log.error(`Subscription ${sub.id} has an unknown price ${item?.price.id}`);
      return;
    }
    await this.db
      .update(projects)
      .set({
        plan: parsed.plan,
        billingInterval: parsed.interval,
        subscriptionStatus: sub.status,
        stripeSubscriptionId: sub.id,
        currentPeriodEnd: item.current_period_end ? new Date(item.current_period_end * 1000) : null,
        cancelAtPeriodEnd: !!(sub.cancel_at_period_end || sub.cancel_at),
      })
      .where(eq(projects.id, projectId));
  }

  /** 5 € for both sides, on the referred person's first paid subscription invoice. Once per person, one level. */
  private async rewardReferral(invoice: Stripe.Invoice) {
    if (invoice.billing_reason !== 'subscription_create' || !invoice.amount_paid) return;
    const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
    if (!customerId) return;
    const [referee] = await this.db.select().from(users).where(eq(users.stripeCustomerId, customerId));
    if (!referee?.referredBy) return;

    const yearStart = new Date(new Date().getFullYear(), 0, 1);
    const [{ n }] = await this.db
      .select({ n: count() })
      .from(referralRewards)
      .where(and(eq(referralRewards.referrerId, referee.referredBy), eq(referralRewards.referrerCredited, true), gte(referralRewards.createdAt, yearStart)));
    await this.db
      .insert(referralRewards)
      .values({ refereeId: referee.id, referrerId: referee.referredBy, invoiceId: invoice.id!, referrerCredited: n < REFERRER_YEARLY_CAP })
      .onConflictDoNothing();
    const [reward] = await this.db.select().from(referralRewards).where(eq(referralRewards.refereeId, referee.id));
    if (reward.invoiceId !== invoice.id) return; // Already rewarded on an earlier invoice.

    const stripe = this.client();
    const credit = (customer: string, side: string) =>
      stripe.customers.createBalanceTransaction(
        customer,
        { amount: -REFERRAL_CREDIT_CENTS, currency: 'eur', description: 'Parrainage Batimboa' },
        { idempotencyKey: `referral-${referee.id}-${side}` },
      );
    await credit(customerId, 'referee');
    if (reward.referrerCredited) await credit(await this.ensureCustomer(reward.referrerId), 'referrer');
  }

  // --- Referral ---------------------------------------------------------------

  async referral(userId: string) {
    const code = await this.ensureReferralCode(userId);
    const [u] = await this.db.select({ referredBy: users.referredBy }).from(users).where(eq(users.id, userId));
    const [{ n }] = await this.db
      .select({ n: count() })
      .from(referralRewards)
      .where(and(eq(referralRewards.referrerId, userId), eq(referralRewards.referrerCredited, true)));
    const [mine] = await this.db.select({ id: referralRewards.refereeId }).from(referralRewards).where(eq(referralRewards.refereeId, userId));
    return {
      code,
      link: this.appUrl(`/connexion?parrain=${code}`),
      rewards: n,
      earnedCents: n * REFERRAL_CREDIT_CENTS + (mine ? REFERRAL_CREDIT_CENTS : 0),
      hasReferrer: !!u.referredBy,
      canApply: !u.referredBy && !(await this.hasPaid(userId)),
    };
  }

  async applyReferral(userId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const [referrer] = await this.db.select({ id: users.id }).from(users).where(eq(users.referralCode, code));
    if (!referrer) throw new BadRequestException('Code de parrainage inconnu.');
    if (referrer.id === userId) throw new BadRequestException('Tu ne peux pas utiliser ton propre code.');
    if (await this.hasPaid(userId)) throw new ConflictException('Le parrainage s’applique avant le premier paiement.');
    const done = await this.db
      .update(users)
      .set({ referredBy: referrer.id })
      .where(and(eq(users.id, userId), isNull(users.referredBy)))
      .returning({ id: users.id });
    if (!done.length) throw new ConflictException('Tu as déjà un parrain.');
  }

  private async hasPaid(userId: string) {
    const [row] = await this.db
      .select({ id: projects.id })
      .from(projects)
      .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
      .where(and(eq(projectMembers.userId, userId), eq(projectMembers.role, 'owner'), isNotNull(projects.subscriptionStatus)))
      .limit(1);
    return !!row;
  }

  private async ensureReferralCode(userId: string): Promise<string> {
    const [u] = await this.db.select({ code: users.referralCode, name: users.displayName }).from(users).where(eq(users.id, userId));
    if (u.code) return u.code;
    const prefix = u.name.normalize('NFD').replace(/[^a-z]/gi, '').toUpperCase().slice(0, 6) || 'BAT';
    for (let i = 0; i < 5; i++) {
      const suffix = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
      const done = await this.db
        .update(users)
        .set({ referralCode: `${prefix}-${suffix}` })
        .where(and(eq(users.id, userId), isNull(users.referralCode)))
        .returning({ code: users.referralCode })
        .catch(() => []); // unique clash: try another suffix
      if (done.length) return done[0].code!;
      const [again] = await this.db.select({ code: users.referralCode }).from(users).where(eq(users.id, userId));
      if (again.code) return again.code;
    }
    throw new ServiceUnavailableException('Réessaie dans un instant.');
  }
}
