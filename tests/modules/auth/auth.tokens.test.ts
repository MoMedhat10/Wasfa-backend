/**
 * LEVEL 1 — unit tests for the JWT helpers.
 *
 * In tests, TOKENS_SECRET_KEY is "test-secret" (set in vitest.config.ts).
 * Useful jsonwebtoken calls:
 *   jwt.verify(token, secret)  returns the payload, or throws if the token is bad
 *   jwt.decode(token)          reads the payload WITHOUT checking the signature
 *
 * To test that something throws: expect(() => doThing()).toThrow()
 */
import { describe, it, expect } from "vitest";
import jwt from "jsonwebtoken";
import { generateAccessToken, generateRefreshToken } from "@modules/auth/auth.tokens";

const user = { _id: "64b7f0c2a1b2c3d4e5f60718", isAdmin: false, isBanned: false };

describe("generateAccessToken", () => {
    // ✅ Worked example
    it("creates a token that verifies with the app's secret", () => {
        const token = generateAccessToken(user);
        expect(() => jwt.verify(token, "test-secret")).not.toThrow();
    });

    it.todo("puts the user's _id and isAdmin in the payload");
    it.todo("fails to verify with a different secret");
    it.todo("expires 5 minutes after it is issued (exp - iat === 300)");
});

describe("generateRefreshToken", () => {
    it.todo("expires 30 days after it is issued");
});
