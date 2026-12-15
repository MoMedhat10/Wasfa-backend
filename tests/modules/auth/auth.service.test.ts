/**
 * The auth service against a real (in-memory) database. Email is faked by helpers/mocks.
 */
import "../../helpers/mocks";
import { describe, it, expect, vi } from "vitest";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import User from "@modules/users/user.model";
import Activity from "@modules/activity/activity.model";
import VerificationToken from "@modules/verification/verificationToken.model";
import { issueToken } from "@modules/verification/verificationToken.service";
import { sendEmail } from "@modules/email/email.client";
import { generateRefreshToken } from "@modules/auth/auth.tokens";
import * as auth from "@modules/auth/auth.service";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createUser, TEST_PASSWORD } from "../../helpers/factories";

useTestDb();

const newAccount = { username: "mo_medhat", email: "mo@example.com", password: "Passw0rd!" };

/** Run fn and return the HttpError it throws (fails the test if it doesn't throw one). */
async function errorFrom(fn: () => Promise<unknown>): Promise<HttpError> {
    try {
        await fn();
    } catch (error) {
        if (error instanceof HttpError) return error;
        throw error;
    }
    throw new Error("expected an HttpError to be thrown");
}

describe("register", () => {
    it("creates an unverified, non-admin user", async () => {
        await auth.register(newAccount);

        const user = await User.findOne({ email: "mo@example.com" });
        expect(user?.username).toBe("mo_medhat");
        expect(user?.isVerified).toBe(false);
        expect(user?.isAdmin).toBe(false);
    });

    it("stores a bcrypt hash, never the plain password", async () => {
        await auth.register(newAccount);

        const user = await User.findOne({ email: "mo@example.com" });
        expect(user?.password).not.toBe("Passw0rd!");
        expect(await bcrypt.compare("Passw0rd!", user!.password!)).toBe(true);
    });

    it("emails a verify link carrying a fresh token", async () => {
        await auth.register(newAccount);

        const user = await User.findOne({ email: "mo@example.com" });
        const token = await VerificationToken.findOne({ userId: user!._id, purpose: "verify-email" });
        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendEmail).mock.calls[0][0]).toMatchObject({ userEmail: "mo@example.com" });
        expect(vi.mocked(sendEmail).mock.calls[0][0].htmlContent).toContain(`/users/${user!._id}/verify/${token!.token}`);
    });

    it("logs a REGISTERED_USER activity", async () => {
        await auth.register(newAccount);

        expect(await Activity.countDocuments({ action: "REGISTERED_USER" })).toBe(1);
    });

    it("rejects an email that is already registered", async () => {
        await createUser({ email: "mo@example.com" });

        const error = await errorFrom(() => auth.register(newAccount));

        expect(error.status).toBe(400);
        expect(error.message).toBe("user already exists.");
    });

    it("stores the email lowercased, so the same address in other casing counts as taken", async () => {
        await auth.register({ ...newAccount, email: "Mo@Example.com" });

        expect(await User.exists({ email: "mo@example.com" })).toBeTruthy();
        const error = await errorFrom(() => auth.register({ ...newAccount, email: "MO@EXAMPLE.COM" }));
        expect(error.status).toBe(400);
    });

    it("removes the new account if the verification email can't be sent, so the user can try again", async () => {
        vi.mocked(sendEmail).mockRejectedValueOnce(new Error("Brevo is down"));

        const error = await errorFrom(() => auth.register(newAccount));

        expect(error.status).toBe(500);
        expect(error.message).toBe("Failed to send verification email!"); // not Brevo's internal message
        expect(await User.countDocuments()).toBe(0);
        expect(await VerificationToken.countDocuments()).toBe(0);
        await expect(auth.register(newAccount)).resolves.toBeUndefined(); // the retry works
    });
});

describe("login", () => {
    it("returns the user with an access token and a refresh token", async () => {
        const user = await createUser({ email: "mo@example.com", isAdmin: true });

        const result = await auth.login({ email: "mo@example.com", password: TEST_PASSWORD });

        expect(result.user._id.toString()).toBe(user._id.toString());
        const access = jwt.verify(result.accessToken, "test-secret") as { _id: string; isAdmin: boolean };
        expect(access).toMatchObject({ _id: user._id.toString(), isAdmin: true });
        expect(() => jwt.verify(result.refreshToken, "test-secret")).not.toThrow();
    });

    it("finds the account whatever the casing of the email typed", async () => {
        await createUser({ email: "mo@example.com" });

        await expect(auth.login({ email: "MO@Example.com", password: TEST_PASSWORD })).resolves.toHaveProperty("accessToken");
    });

    it("logs a LOGGED_IN activity", async () => {
        await createUser({ email: "mo@example.com" });

        await auth.login({ email: "mo@example.com", password: TEST_PASSWORD });

        expect(await Activity.countDocuments({ action: "LOGGED_IN" })).toBe(1);
    });

    // Unknown email and wrong password must look EXACTLY the same, so nobody can
    // find out which emails have accounts by trying them.
    it("answers 400 'Invalid email or password.' for an unknown email", async () => {
        const error = await errorFrom(() => auth.login({ email: "nobody@example.com", password: TEST_PASSWORD }));

        expect(error.status).toBe(400);
        expect(error.message).toBe("Invalid email or password.");
    });

    it("answers the very same error for a wrong password", async () => {
        await createUser({ email: "mo@example.com" });

        const error = await errorFrom(() => auth.login({ email: "mo@example.com", password: "Wr0ng-password!" }));

        expect(error.status).toBe(400);
        expect(error.message).toBe("Invalid email or password.");
    });

    it("doesn't reveal that an unverified account exists to someone without its password", async () => {
        await createUser({ email: "mo@example.com", isVerified: false });

        const error = await errorFrom(() => auth.login({ email: "mo@example.com", password: "Wr0ng-password!" }));

        expect(error.message).toBe("Invalid email or password.");
    });

    it("asks an unverified user with the right password to verify first", async () => {
        await createUser({ email: "mo@example.com", isVerified: false });

        const error = await errorFrom(() => auth.login({ email: "mo@example.com", password: TEST_PASSWORD }));

        expect(error.status).toBe(400);
        expect(error.message).toBe("please verify your account to login.");
    });

    it("refuses a banned user with 403, flagged so the app can show the banned page", async () => {
        await createUser({ email: "mo@example.com", isBanned: true });

        const error = await errorFrom(() => auth.login({ email: "mo@example.com", password: TEST_PASSWORD }));

        expect(error.status).toBe(403);
        expect(error.message).toBe("Your account is banned");
        expect(error.body).toEqual({ isBanned: true });
    });

    it("doesn't reveal a ban to someone without the password", async () => {
        await createUser({ email: "mo@example.com", isBanned: true });

        const error = await errorFrom(() => auth.login({ email: "mo@example.com", password: "Wr0ng-password!" }));

        expect(error.status).toBe(400);
        expect(error.message).toBe("Invalid email or password.");
    });
});

describe("refreshAccessToken", () => {
    it("returns a new access token for a valid refresh token", async () => {
        const user = await createUser();

        const token = await auth.refreshAccessToken(generateRefreshToken({ _id: user._id.toString(), isAdmin: false }));

        expect((jwt.verify(token, "test-secret") as { _id: string })._id).toBe(user._id.toString());
    });

    it("carries the user's CURRENT flags, not the ones from when the refresh token was made", async () => {
        const user = await createUser({ isAdmin: false });
        const refreshToken = generateRefreshToken({ _id: user._id.toString(), isAdmin: false });
        await User.findByIdAndUpdate(user._id, { isAdmin: true }); // promoted after logging in

        const token = await auth.refreshAccessToken(refreshToken);

        expect((jwt.verify(token, "test-secret") as { isAdmin: boolean }).isAdmin).toBe(true);
    });

    it("answers 401 for a garbage refresh token", async () => {
        const error = await errorFrom(() => auth.refreshAccessToken("not.a.jwt"));

        expect(error.status).toBe(401);
        expect(error.message).toBe("Invalid refresh token");
    });

    it("answers 401 for an expired refresh token", async () => {
        const user = await createUser();
        const expired = jwt.sign({ _id: user._id.toString() }, "test-secret", { expiresIn: -10 });

        expect((await errorFrom(() => auth.refreshAccessToken(expired))).status).toBe(401);
    });

    it("answers 401 when the user no longer exists", async () => {
        const refreshToken = generateRefreshToken({ _id: new Types.ObjectId().toString(), isAdmin: false });

        const error = await errorFrom(() => auth.refreshAccessToken(refreshToken));

        expect(error.status).toBe(401);
        expect(error.message).toBe("User not found");
    });

    it("answers 401 once the user's tokenVersion moved on (password changed since)", async () => {
        const user = await createUser();
        const refreshToken = generateRefreshToken({ _id: user._id.toString(), isAdmin: false }, 0);
        await User.findByIdAndUpdate(user._id, { tokenVersion: 1 });

        const error = await errorFrom(() => auth.refreshAccessToken(refreshToken));

        expect(error.status).toBe(401);
        expect(error.message).toBe("Invalid refresh token");
    });

    it("accepts a refresh token from before token versions (no tv) while the version is 0", async () => {
        const user = await createUser();
        const legacy = jwt.sign({ _id: user._id.toString(), isAdmin: false }, "test-secret", { expiresIn: "30d" });

        expect(await auth.refreshAccessToken(legacy)).toEqual(expect.any(String));
    });

    it("refuses a user who was banned after logging in", async () => {
        const user = await createUser();
        const refreshToken = generateRefreshToken({ _id: user._id.toString(), isAdmin: false });
        await User.findByIdAndUpdate(user._id, { isBanned: true });

        const error = await errorFrom(() => auth.refreshAccessToken(refreshToken));

        expect(error.status).toBe(403);
        expect(error.body).toEqual({ isBanned: true });
    });
});

describe("verifyEmail", () => {
    it("marks the user verified and uses up the token", async () => {
        const user = await createUser({ isVerified: false });
        const { token } = await issueToken(user._id, "verify-email");

        await auth.verifyEmail(user._id.toString(), token);

        expect((await User.findById(user._id))?.isVerified).toBe(true);
        expect(await VerificationToken.countDocuments()).toBe(0);
    });

    it("refuses the same link a second time", async () => {
        const user = await createUser({ isVerified: false });
        const { token } = await issueToken(user._id, "verify-email");
        await auth.verifyEmail(user._id.toString(), token);

        const error = await errorFrom(() => auth.verifyEmail(user._id.toString(), token));

        expect(error.status).toBe(400);
        expect(error.message).toBe("Invalid link!");
    });

    it("logs a VERIFIED_EMAIL activity", async () => {
        const user = await createUser({ isVerified: false });
        const { token } = await issueToken(user._id, "verify-email");

        await auth.verifyEmail(user._id.toString(), token);

        expect(await Activity.countDocuments({ action: "VERIFIED_EMAIL" })).toBe(1);
    });

    it("answers 400 'Invalid link!' for a wrong token", async () => {
        const user = await createUser({ isVerified: false });

        const error = await errorFrom(() => auth.verifyEmail(user._id.toString(), "f".repeat(64)));

        expect(error.status).toBe(400);
        expect((await User.findById(user._id))?.isVerified).toBe(false);
    });

    it("doesn't accept a reset-password token as a verify link", async () => {
        const user = await createUser({ isVerified: false });
        const { token } = await issueToken(user._id, "reset-password");

        expect((await errorFrom(() => auth.verifyEmail(user._id.toString(), token))).status).toBe(400);
    });

    it("answers 404 for an unknown user", async () => {
        const error = await errorFrom(() => auth.verifyEmail(new Types.ObjectId().toString(), "abc"));

        expect(error.status).toBe(404);
        expect(error.message).toBe("User not found!");
    });

    it("answers 404 (not a server error) for a mangled user id in the link", async () => {
        const error = await errorFrom(() => auth.verifyEmail("not-an-id", "abc"));

        expect(error.status).toBe(404);
    });
});

describe("resendVerification", () => {
    it("emails a new link, and the old one stops working", async () => {
        const user = await createUser({ isVerified: false });
        const old = await issueToken(user._id, "verify-email");

        await auth.resendVerification(user._id.toString());

        const current = await VerificationToken.findOne({ userId: user._id });
        expect(current?.token).not.toBe(old.token);
        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendEmail).mock.calls[0][0].htmlContent).toContain(`/verify/${current!.token}`);
    });

    it("answers 400 for a user who is already verified", async () => {
        const user = await createUser({ isVerified: true });

        const error = await errorFrom(() => auth.resendVerification(user._id.toString()));

        expect(error.status).toBe(400);
        expect(error.message).toBe("User already verified!");
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it("answers 404 for an unknown user", async () => {
        expect((await errorFrom(() => auth.resendVerification(new Types.ObjectId().toString()))).status).toBe(404);
    });

    it("answers 404 (not a server error) for a mangled user id", async () => {
        expect((await errorFrom(() => auth.resendVerification("not-an-id"))).status).toBe(404);
    });

    it("answers 500 with a generic message when the email can't be sent (Brevo's own error stays in the logs)", async () => {
        const user = await createUser({ isVerified: false });
        vi.mocked(sendEmail).mockRejectedValueOnce(new Error("Authentication failed. Please check your Brevo API key."));

        const error = await errorFrom(() => auth.resendVerification(user._id.toString()));

        expect(error.status).toBe(500);
        expect(error.message).toBe("Failed to send verification email!");
    });
});
