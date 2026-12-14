import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users } from '../database/schema.js';
import type { User } from './user.js';

/** Only `User` objects leave this class: password hashes stay inside. */
@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async create(email: string, displayName: string, passwordHash: string): Promise<User | null> {
    const rows = await this.db
      .insert(users)
      .values({ id: randomUUID(), email: normalizeEmail(email), displayName: displayName.trim(), passwordHash })
      .onConflictDoNothing({ target: users.email })
      .returning();
    return rows[0] ? toUser(rows[0]) : null;
  }

  async findById(id: string): Promise<User | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id));
    return row ? toUser(row) : null;
  }

  async findCredentials(email: string): Promise<{ user: User; passwordHash: string | null } | null> {
    const [row] = await this.db.select().from(users).where(eq(users.email, normalizeEmail(email)));
    return row ? { user: toUser(row), passwordHash: row.passwordHash } : null;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.update(users).set({ passwordHash }).where(eq(users.id, id));
  }
}

export const normalizeEmail = (email: string) => email.trim().normalize('NFC').toLowerCase();

const toUser = (row: typeof users.$inferSelect): User => ({
  id: row.id,
  email: row.email,
  emailVerified: row.emailVerified,
  displayName: row.displayName,
});
