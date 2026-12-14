/**
 * The HTML of the account emails. Pure functions: they only read CLIENT_DOMAIN.
 * In tests CLIENT_DOMAIN is "http://localhost:5173" (vitest.config.mts).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { generateVerificationEmailTemplate, generateResetPasswordEmailTemplate } from "@modules/email/email.templates";

const user = { username: "mo_medhat", id: "64b7f0c2a1b2c3d4e5f60718" };
const token = "abc123";

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("generateVerificationEmailTemplate", () => {
    it("links to the frontend's verify page for this user and token", () => {
        const html = generateVerificationEmailTemplate(user, token);

        expect(html).toContain(`href="http://localhost:5173/users/${user.id}/verify/${token}"`);
    });

    it("greets the user by name", () => {
        expect(generateVerificationEmailTemplate(user, token)).toContain("Welcome to Wasfa, mo_medhat!");
    });

    it("says the link expires in 24 hours (matching TOKEN_TTL_SECONDS)", () => {
        expect(generateVerificationEmailTemplate(user, token)).toContain("expire in 24 hours");
    });

    it("uses the first origin when CLIENT_DOMAIN lists several (as CORS allows)", () => {
        vi.stubEnv("CLIENT_DOMAIN", "https://wasfa.vercel.app, https://www.wasfa.app");

        const html = generateVerificationEmailTemplate(user, token);

        expect(html).toContain(`href="https://wasfa.vercel.app/users/${user.id}/verify/${token}"`);
        expect(html).not.toContain("www.wasfa.app");
    });
});

describe("generateResetPasswordEmailTemplate", () => {
    it("links to the frontend's reset-password page for this user and token", () => {
        const html = generateResetPasswordEmailTemplate(user, token);

        expect(html).toContain(`href="http://localhost:5173/users/${user.id}/reset-password/${token}"`);
    });

    it("does not link to the verify page", () => {
        expect(generateResetPasswordEmailTemplate(user, token)).not.toContain("/verify/");
    });

    it("says the link expires in 24 hours", () => {
        expect(generateResetPasswordEmailTemplate(user, token)).toContain("expire in 24 hours");
    });

    it("uses the first origin when CLIENT_DOMAIN lists several", () => {
        vi.stubEnv("CLIENT_DOMAIN", "https://wasfa.vercel.app,https://www.wasfa.app");

        expect(generateResetPasswordEmailTemplate(user, token)).toContain(
            `href="https://wasfa.vercel.app/users/${user.id}/reset-password/${token}"`,
        );
    });
});
