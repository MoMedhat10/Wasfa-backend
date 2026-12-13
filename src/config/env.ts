import { z } from "zod";

// Validates required environment variables at boot so a misconfigured deploy
// fails immediately with a clear message instead of breaking on first request.
const required = z.string().trim().min(1);

const envSchema = z.object({
    DB_URI: required,
    TOKENS_SECRET_KEY: required,
    CLIENT_DOMAIN: required,
    BREVO_API_KEY: required,
    APP_EMAIL_ADDRESS: required,
    CLOUDINARY_CLOUD_NAME: required,
    CLOUDINARY_API_KEY: required,
    CLOUDINARY_API_SECRET: required,
    STRIPE_SECRET_KEY: required,
    STRIPE_WEBHOOK_SECRET: required,
    STRIPE_BASIC_PLAN_PRICE_ID: required,
    STRIPE_PRO_PLAN_PRICE_ID: required,
    // Billing portal configuration (bpc_…) with plan switching enabled; Stripe's default is used when unset.
    STRIPE_PORTAL_CONFIGURATION_ID: z.string().trim().startsWith("bpc_").optional(),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
    const missing = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    console.error(`Missing or empty environment variables: ${missing}`);
    process.exit(1);
}
