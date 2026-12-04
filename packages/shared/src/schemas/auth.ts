import { z } from "zod";
import { emailSchema } from "./common.js";

export const emailCodeRequestSchema = z.object({ email: emailSchema });
export type EmailCodeRequest = z.infer<typeof emailCodeRequestSchema>;

export const emailCodeVerifySchema = z.object({
  email: emailSchema,
  code: z.string().trim().regex(/^\d{6}$/),
});
export type EmailCodeVerify = z.infer<typeof emailCodeVerifySchema>;

const tenantSlugSchema = z.string().trim().min(1).max(64);

export const adminPasswordLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  tenantSlug: tenantSlugSchema,
});

export const adminPasswordResetRequestSchema = z.object({
  email: emailSchema,
  tenantSlug: tenantSlugSchema,
});

export const adminPasswordResetSchema = z.object({
  token: z.string().min(32).max(128),
  password: z.string().min(1).max(128),
});

/** Relative in-app paths only — prevents open redirects. */
export const returnToSchema = z
  .string()
  .max(512)
  .regex(/^\/(?!\/)[\w\-./?=&%:]*$/)
  .default("/");
