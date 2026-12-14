import { z } from 'zod';
import { CITIES, FINISHES } from '../database/schema.js';

export const estimateQuerySchema = z.object({
  surface: z.coerce.number().int().min(10).max(5000),
  city: z.enum(CITIES),
  finish: z.enum(FINISHES),
});
export type EstimateQuery = z.infer<typeof estimateQuerySchema>;

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(80),
  city: z.enum(CITIES),
  surfaceM2: z.number().int().min(10).max(5000),
  finish: z.enum(FINISHES),
});
export type CreateProjectDto = z.infer<typeof createProjectSchema>;

export const updateStepSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    amountCents: z.number().int().min(0).max(100_000_000).optional(),
    plannedFor: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .nullable()
      .optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Rien à modifier.');
export type UpdateStepDto = z.infer<typeof updateStepSchema>;

export const joinSchema = z.object({ code: z.string().trim().min(6).max(32) });
export type JoinDto = z.infer<typeof joinSchema>;
