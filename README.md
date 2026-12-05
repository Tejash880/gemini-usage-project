# EdgeLog — Trading Journal & AI Performance Coach

Production-ready MVP of **EdgeLog**: a dark-themed, mobile-first Next.js (App Router) trading journal, analytics dashboard, CSV importer, Stripe subscription SaaS, and Anthropic Claude AI coaching platform.

## Tech Stack
- **Framework:** Next.js 15 (App Router, strict TypeScript), deployed on Vercel
- **Styling:** Tailwind CSS + shadcn/ui-style primitives + CSS variable dark design system
- **Database / Auth / Storage:** Supabase (Postgres + mandatory RLS on every table + private `trade-images` bucket)
- **Payments:** Stripe Checkout, Customer Portal, and idempotent Webhooks
- **AI:** Anthropic Claude API (server-side only, metered & rate-limited)
- **Charts / Forms / CSV:** Recharts, React Hook Form + Zod, Papa Parse, date-fns
- **Testing:** Vitest (unit tests) & Playwright (smoke test)

## Environment Variables
Copy `.env.example` to `.env.local` and configure:

| Variable | Where to obtain |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Dashboard → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase Dashboard → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase Dashboard → Project Settings → API (server only) |
| `ANTHROPIC_API_KEY` | Anthropic Console → API Keys |
| `AI_MODEL_FAST` | Default `claude-3-5-haiku-latest` (reviews, patterns, chat) |
| `AI_MODEL_REPORTS` | Default `claude-3-5-sonnet-latest` (weekly reports) |
| `STRIPE_SECRET_KEY` | Stripe Dashboard → Developers → API Keys |
| `STRIPE_WEBHOOK_SECRET` | Stripe CLI (`stripe listen`) or Stripe Dashboard Webhook |
| `STRIPE_PRICE_PRO_MONTHLY` | Stripe Product Catalog → Pro Monthly Price ID (~$15/mo) |
| `STRIPE_PRICE_PRO_YEARLY` | Stripe Product Catalog → Pro Yearly Price ID (~$144/yr) |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally, production domain on Vercel |
| `CRON_SECRET` | Random 32-byte hex secret (`openssl rand -hex 32`) |
| `RESEND_API_KEY` | Optional: Resend Dashboard → API Keys (weekly report emails) |

## Quick Start
```bash
npm install
cp .env.example .env.local
# Apply supabase/migrations/20250101000000_initial_schema.sql in Supabase SQL Editor or `supabase db push`
npm run type-check
npm run lint
npm run test
npm run dev
```

### Seed 300 Realistic Trades (Dev/Demo)
```bash
SEED_USER_ID=<your-supabase-user-uuid> npm run seed
```

### Local Stripe Webhook Testing
```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

## Production Launch Checklist
- [ ] All environment variables configured in Vercel (Production)
- [ ] Supabase SQL migration `20250101000000_initial_schema.sql` applied
- [ ] RLS verified with two separate test accounts (cross-user read/write blocked)
- [ ] Private `trade-images` Storage bucket policies confirmed (`{user_id}/` prefix)
- [ ] Google OAuth redirect URL configured in Supabase Auth (`https://<domain>/auth/callback`)
- [ ] Stripe swapped from Test Mode to Live Mode keys and Live Price IDs
- [ ] Live Stripe webhook registered for `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`
- [ ] Vercel Cron active for `/api/cron/weekly-reports` (`0 18 * * 0`) with `CRON_SECRET`
- [ ] Custom domain + SSL verified on Vercel
- [ ] Legal review completed for `/terms` and `/privacy`
- [ ] Privacy-friendly analytics (e.g., Plausible) and error monitoring (e.g., Sentry) enabled
