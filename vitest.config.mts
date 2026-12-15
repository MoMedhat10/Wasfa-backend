import { fileURLToPath } from "url";
import { defineConfig } from "vitest/config";

const src = (dir: string) => fileURLToPath(new URL(`./src/${dir}`, import.meta.url));

export default defineConfig({
    // Same path aliases as tsconfig.json, so tests import code exactly like the app does.
    resolve: {
        alias: {
            "@config": src("config"),
            "@shared": src("shared"),
            "@modules": src("modules"),
        },
    },
    test: {
        environment: "node",
        include: ["tests/**/*.test.ts"],
        // Starting the in-memory MongoDB can take a few seconds (longer on the first run,
        // when it downloads the binary), so DB tests get more time than the 5s default.
        testTimeout: 15_000,
        hookTimeout: 60_000,
        // Every test starts with fresh mocks: call history cleared, vi.spyOn spies restored.
        clearMocks: true,
        restoreMocks: true,
        // `npm run test:coverage`: which lines and branches of src/ the tests run.
        coverage: {
            provider: "v8",
            include: ["src/**/*.ts"],
            exclude: [
                "src/index.ts",      // starts the server and connects to the real database
                "src/config/**",     // env check and DB connection, both for the real server
                "src/scripts/**",    // the seed script, run by hand
                "src/**/*.types.ts", // type declarations only
                "src/shared/types/**",
            ],
            reporter: ["text-summary", "text", "html"],
            reportsDirectory: "coverage",
            // A floor a little under today's numbers (99.6% lines, 95% branches): CI fails if a
            // change drops coverage noticeably, without failing on a line or two.
            thresholds: {
                statements: 97,
                lines: 97,
                functions: 97,
                branches: 92,
            },
        },
        // Dummy values: enough for src/app.ts to load without a .env file or any real service.
        // Nothing here reaches MongoDB, Stripe, Brevo or Cloudinary.
        env: {
            NODE_ENV: "test",
            LOG_LEVEL: "silent",
            CLIENT_DOMAIN: "http://localhost:5173",
            TOKENS_SECRET_KEY: "test-secret",
            STRIPE_SECRET_KEY: "sk_test_dummy",
            STRIPE_WEBHOOK_SECRET: "whsec_dummy",
            STRIPE_BASIC_PLAN_PRICE_ID: "price_test_basic",
            STRIPE_PRO_PLAN_PRICE_ID: "price_test_pro",
            BREVO_API_KEY: "test-brevo-key",
            APP_EMAIL_ADDRESS: "noreply@wasfa.test",
            GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
        },
    },
});
