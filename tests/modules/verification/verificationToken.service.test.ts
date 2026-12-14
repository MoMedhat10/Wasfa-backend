/**
 * One-time tokens behind the emailed links (verify email, reset password).
 * Service tests: real Mongoose model, in-memory MongoDB.
 */
import { describe, it, expect } from "vitest";
import { Types } from "mongoose";
import VerificationToken, { TOKEN_TTL_SECONDS } from "@modules/verification/verificationToken.model";
import { issueToken, findValidToken } from "@modules/verification/verificationToken.service";
import { useTestDb } from "../../helpers/db";

useTestDb();

const HOUR = 60 * 60 * 1000;
const userA = new Types.ObjectId();
const userB = new Types.ObjectId();

/** Move a token's createdAt into the past, bypassing Mongoose's automatic timestamps. */
const makeOlder = async (id: Types.ObjectId, ageMs: number) => {
    await VerificationToken.collection.updateOne({ _id: id }, { $set: { createdAt: new Date(Date.now() - ageMs) } });
};

describe("issueToken", () => {
    it("creates a token for the user and purpose", async () => {
        const issued = await issueToken(userA, "verify-email");

        expect(issued.userId.toString()).toBe(userA.toString());
        expect(issued.purpose).toBe("verify-email");
        expect(await VerificationToken.countDocuments()).toBe(1);
    });

    it("generates a long random token (64 hex characters = 32 random bytes)", async () => {
        const issued = await issueToken(userA, "verify-email");

        expect(issued.token).toMatch(/^[0-9a-f]{64}$/);
    });

    it("generates a different token every time", async () => {
        const first = await issueToken(userA, "verify-email");
        const second = await issueToken(userB, "verify-email");

        expect(first.token).not.toBe(second.token);
    });

    it("replaces the user's earlier token of the same purpose, so only the newest link works", async () => {
        const old = await issueToken(userA, "verify-email");
        const fresh = await issueToken(userA, "verify-email");

        expect(await findValidToken(userA, old.token, "verify-email")).toBeNull();
        expect(await findValidToken(userA, fresh.token, "verify-email")).not.toBeNull();
        expect(await VerificationToken.countDocuments({ userId: userA })).toBe(1);
    });

    it("keeps the user's token for another purpose", async () => {
        const reset = await issueToken(userA, "reset-password");
        await issueToken(userA, "verify-email");

        expect(await findValidToken(userA, reset.token, "reset-password")).not.toBeNull();
    });

    it("keeps other users' tokens", async () => {
        const other = await issueToken(userB, "verify-email");
        await issueToken(userA, "verify-email");

        expect(await findValidToken(userB, other.token, "verify-email")).not.toBeNull();
    });
});

describe("findValidToken", () => {
    it("finds a token with the right user, token and purpose", async () => {
        const issued = await issueToken(userA, "reset-password");

        const found = await findValidToken(userA, issued.token, "reset-password");

        expect(found?._id.toString()).toBe(issued._id.toString());
    });

    it("returns null for a wrong token", async () => {
        await issueToken(userA, "reset-password");

        expect(await findValidToken(userA, "f".repeat(64), "reset-password")).toBeNull();
    });

    it("returns null for another user's token (a link can't be used on someone else's account)", async () => {
        const issued = await issueToken(userA, "reset-password");

        expect(await findValidToken(userB, issued.token, "reset-password")).toBeNull();
    });

    it("returns null for the wrong purpose (a verify link can't reset a password)", async () => {
        const issued = await issueToken(userA, "verify-email");

        expect(await findValidToken(userA, issued.token, "reset-password")).toBeNull();
    });

    it("accepts an old token saved before purposes existed, for any purpose", async () => {
        const legacy = await VerificationToken.create({ userId: userA, token: "a".repeat(64) });

        expect(await findValidToken(userA, legacy.token, "verify-email")).not.toBeNull();
        expect(await findValidToken(userA, legacy.token, "reset-password")).not.toBeNull();
    });

    it("still accepts a token just under 24 hours old", async () => {
        const issued = await issueToken(userA, "verify-email");
        await makeOlder(issued._id as Types.ObjectId, 23.9 * HOUR);

        expect(await findValidToken(userA, issued.token, "verify-email")).not.toBeNull();
    });

    it("returns null for a token over 24 hours old, even before MongoDB's TTL sweep deletes it", async () => {
        const issued = await issueToken(userA, "verify-email");
        await makeOlder(issued._id as Types.ObjectId, 24 * HOUR + 60_000);

        expect(await VerificationToken.countDocuments()).toBe(1); // still stored…
        expect(await findValidToken(userA, issued.token, "verify-email")).toBeNull(); // …but no longer valid
    });
});

describe("the TTL index", () => {
    it("tells MongoDB to delete tokens 24 hours after they were created", async () => {
        const indexes = await VerificationToken.collection.indexes();
        const ttl = indexes.find((index) => index.key.createdAt === 1);

        expect(TOKEN_TTL_SECONDS).toBe(24 * 60 * 60);
        expect(ttl?.expireAfterSeconds).toBe(TOKEN_TTL_SECONDS);
    });
});
