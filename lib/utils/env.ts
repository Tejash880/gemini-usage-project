import { z } from "zod";

const serverEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(10),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(10),
  BROKER_ENCRYPTION_KEY: z.string().min(16),
});

export interface EnvValidationStatus {
  ok: boolean;
  missing: string[];
  integrations: {
    gemini: boolean;
    metaapi: boolean;
    resend: boolean;
    cronSecret: boolean;
  };
}

export function validateServerEnv(): EnvValidationStatus {
  const parsed = serverEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    BROKER_ENCRYPTION_KEY: process.env.BROKER_ENCRYPTION_KEY,
  });

  const missing: string[] = [];
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "unknown");
      if (!missing.includes(key)) missing.push(key);
    }
  }

  return {
    ok: parsed.success,
    missing,
    integrations: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      metaapi: Boolean(process.env.METAAPI_TOKEN?.trim()),
      resend: Boolean(process.env.RESEND_API_KEY?.trim()),
      cronSecret: Boolean(process.env.CRON_SECRET?.trim()),
    },
  };
}
