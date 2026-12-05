import { z } from 'zod';

const email = z.string().email().max(254).transform(value => value.toLowerCase().trim());
const password = z.string().min(12, 'Use a password with at least 12 characters.').refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 UTF-8 bytes.');
export const registerSchema = z.object({ name: z.string().trim().min(1).max(60), email, password }).strict();
export const loginSchema = z.object({ email, password: z.string().min(1).max(200) }).strict();
export const chatSchema = z.object({ question: z.string().trim().min(1).max(1500),
  mode: z.enum(['qa', 'summarize', 'actions']).default('qa'),
  conversationId: z.uuid().optional(), documentIds: z.array(z.uuid()).max(3).default([]),
}).strict();
