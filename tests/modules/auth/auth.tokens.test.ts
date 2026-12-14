/**
 * Unit tests for the JWT helpers. In tests TOKENS_SECRET_KEY is "test-secret".
 */
import { describe, it, expect } from "vitest";
import jwt from "jsonwebtoken";
import { generateAccessToken, generateRefreshToken } from "@modules/auth/auth.tokens";

const user = { _id: "64b7f0c2a1b2c3d4e5f60718", isAdmin: false, isBanned: false };

/** The payload of a token, read without checking its signature. */
const payloadOf = (token: string) => jwt.decode(token) as { _id: string; isAdmin: boolean; isBanned?: boolean; iat: number; exp: number };

describe("generateAccessToken", () => {
    it("creates a token that verifies with the app's secret", () => {
        const token = generateAccessToken(user);

        expect(() => jwt.verify(token, "test-secret")).not.toThrow();
    });

    it("puts the user's _id, isAdmin and isBanned in the payload", () => {
        const payload = payloadOf(generateAccessToken({ ...user, isAdmin: true, isBanned: true }));

        expect(payload).toMatchObject({ _id: user._id, isAdmin: true, isBanned: true });
    });

    it("puts nothing else of the user in the payload", () => {
        const payload = payloadOf(generateAccessToken({ ...user, email: "mo@example.com" } as never));

        expect(Object.keys(payload).sort()).toEqual(["_id", "exp", "iat", "isAdmin", "isBanned"]);
    });

    it("fails to verify with a different secret", () => {
        const token = generateAccessToken(user);

        expect(() => jwt.verify(token, "another-secret")).toThrow("invalid signature");
    });

    it("expires 5 minutes after it is issued (exp - iat === 300)", () => {
        const { iat, exp } = payloadOf(generateAccessToken(user));

        expect(exp - iat).toBe(5 * 60);
    });
});

describe("generateRefreshToken", () => {
    it("expires 30 days after it is issued", () => {
        const { iat, exp } = payloadOf(generateRefreshToken(user));

        expect(exp - iat).toBe(30 * 24 * 60 * 60);
    });

    it("verifies with the app's secret and carries the user's _id", () => {
        const payload = jwt.verify(generateRefreshToken(user), "test-secret") as { _id: string };

        expect(payload._id).toBe(user._id);
    });
});
