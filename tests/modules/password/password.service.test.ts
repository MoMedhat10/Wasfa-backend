/**
 * Password reset, against a real (in-memory) database. Email is faked by helpers/mocks.
 */
import "../../helpers/mocks";
import { describe, it, expect, vi } from "vitest";
import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import User from "@modules/users/user.model";
import Activity from "@modules/activity/activity.model";
import VerificationToken from "@modules/verification/verificationToken.model";
import { issueToken } from "@modules/verification/verificationToken.service";
import { sendEmail } from "@modules/email/email.client";
import * as password from "@modules/password/password.service";
import { login } from "@modules/auth/auth.service";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createUser, TEST_PASSWORD } from "../../helpers/factories";

useTestDb();

const NEW_PASSWORD = "N3w-Passw0rd!";

async function errorFrom(fn: () => Promise<unknown>): Promise<HttpError> {
    try {
        await fn();
    } catch (error) {
        if (error instanceof HttpError) return error;
        throw error;
    }
    throw new Error("expected an HttpError to be thrown");
}

/** Move a token's createdAt into the past, bypassing Mongoose's automatic timestamps. */
const makeOlder = (id: unknown, ageMs: number) =>
    VerificationToken.collection.updateOne({ _id: id as Types.ObjectId }, { $set: { createdAt: new Date(Date.now() - ageMs) } });

describe("sendResetLink", () => {
    it("emails the user a reset link with a fresh reset-password token", async () => {
        const user = await createUser({ email: "mo@example.com" });

        await password.sendResetLink({ email: "mo@example.com" });

        const token = await VerificationToken.findOne({ userId: user._id, purpose: "reset-password" });
        expect(sendEmail).toHaveBeenCalledTimes(1);
        const message = vi.mocked(sendEmail).mock.calls[0][0];
        expect(message).toMatchObject({ userEmail: "mo@example.com", subject: "Reset Password" });
        expect(message.htmlContent).toContain(`/users/${user._id}/reset-password/${token!.token}`);
    });

    it("logs a REQUESTED_RESET_PASSWORD activity", async () => {
        await createUser({ email: "mo@example.com" });

        await password.sendResetLink({ email: "mo@example.com" });

        expect(await Activity.countDocuments({ action: "REQUESTED_RESET_PASSWORD" })).toBe(1);
    });

    it("makes the previous reset link stop working", async () => {
        const user = await createUser({ email: "mo@example.com" });
        const old = await issueToken(user._id, "reset-password");

        await password.sendResetLink({ email: "mo@example.com" });

        expect((await errorFrom(() => password.checkResetLink(user._id.toString(), old.token))).status).toBe(400);
    });

    it("leaves a pending verify-email link working", async () => {
        const user = await createUser({ email: "mo@example.com", isVerified: false });
        const verify = await issueToken(user._id, "verify-email");

        await password.sendResetLink({ email: "mo@example.com" });

        expect(await VerificationToken.exists({ _id: verify._id })).toBeTruthy();
    });

    it("finds the account whatever the casing of the email", async () => {
        await createUser({ email: "mo@example.com" });

        await password.sendResetLink({ email: "MO@example.com" });

        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("succeeds quietly for an unknown email, so nobody can find out which emails have accounts", async () => {
        await expect(password.sendResetLink({ email: "nobody@example.com" })).resolves.toBeUndefined();

        expect(sendEmail).not.toHaveBeenCalled();
        expect(await VerificationToken.countDocuments()).toBe(0);
    });

    it("answers 500 with a generic message when the email can't be sent, and logs no activity", async () => {
        await createUser({ email: "mo@example.com" });
        vi.mocked(sendEmail).mockRejectedValueOnce(new Error("Brevo is down"));

        const error = await errorFrom(() => password.sendResetLink({ email: "mo@example.com" }));

        expect(error.status).toBe(500);
        expect(error.message).toBe("Failed to send reset password link!");
        expect(await Activity.countDocuments()).toBe(0);
    });
});

describe("checkResetLink", () => {
    it("passes for a valid link", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");

        await expect(password.checkResetLink(user._id.toString(), token)).resolves.toBeUndefined();
    });

    it("doesn't use the link up (the user still has to submit the new password)", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");

        await password.checkResetLink(user._id.toString(), token);

        await expect(password.checkResetLink(user._id.toString(), token)).resolves.toBeUndefined();
    });

    it("answers 400 'Invalid link!' for a wrong token", async () => {
        const user = await createUser();

        const error = await errorFrom(() => password.checkResetLink(user._id.toString(), "f".repeat(64)));

        expect(error.status).toBe(400);
        expect(error.message).toBe("Invalid link!");
    });

    it("doesn't accept a verify-email token as a reset link", async () => {
        const user = await createUser({ isVerified: false });
        const { token } = await issueToken(user._id, "verify-email");

        expect((await errorFrom(() => password.checkResetLink(user._id.toString(), token))).status).toBe(400);
    });

    it("answers 400 for a link over 24 hours old", async () => {
        const user = await createUser();
        const issued = await issueToken(user._id, "reset-password");
        await makeOlder(issued._id, 25 * 60 * 60 * 1000);

        expect((await errorFrom(() => password.checkResetLink(user._id.toString(), issued.token))).status).toBe(400);
    });

    it("answers 404 for an unknown user", async () => {
        const error = await errorFrom(() => password.checkResetLink(new Types.ObjectId().toString(), "abc"));

        expect(error.status).toBe(404);
        expect(error.message).toBe("User not found!");
    });

    it("answers 404 (not a server error) for a mangled user id in the link", async () => {
        expect((await errorFrom(() => password.checkResetLink("not-an-id", "abc"))).status).toBe(404);
    });
});

describe("resetPassword", () => {
    it("sets the new password: it logs in, the old one no longer does", async () => {
        const user = await createUser({ email: "mo@example.com" });
        const { token } = await issueToken(user._id, "reset-password");

        await password.resetPassword(user._id.toString(), token, { password: NEW_PASSWORD });

        await expect(login({ email: "mo@example.com", password: NEW_PASSWORD })).resolves.toHaveProperty("accessToken");
        await expect(login({ email: "mo@example.com", password: TEST_PASSWORD })).rejects.toThrow("Invalid email or password.");
    });

    it("ends the account's other sessions: tokenVersion goes up", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");

        await password.resetPassword(user._id.toString(), token, { password: NEW_PASSWORD });

        expect((await User.findById(user._id))!.tokenVersion).toBe(1);
    });

    it("lets a Google-only account add a password, keeping Google sign-in", async () => {
        const user = await createUser({ email: "mo@gmail.com", googleId: "google-sub-123", password: null });
        const { token } = await issueToken(user._id, "reset-password");

        await password.resetPassword(user._id.toString(), token, { password: NEW_PASSWORD });

        await expect(login({ email: "mo@gmail.com", password: NEW_PASSWORD })).resolves.toHaveProperty("accessToken");
        expect((await User.findById(user._id))!.googleId).toBe("google-sub-123");
    });

    it("stores the new password hashed", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");

        await password.resetPassword(user._id.toString(), token, { password: NEW_PASSWORD });

        const saved = await User.findById(user._id);
        expect(saved!.password).not.toBe(NEW_PASSWORD);
        expect(await bcrypt.compare(NEW_PASSWORD, saved!.password!)).toBe(true);
    });

    it("uses the link up, so it can't reset the password a second time", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");
        await password.resetPassword(user._id.toString(), token, { password: NEW_PASSWORD });

        const error = await errorFrom(() => password.resetPassword(user._id.toString(), token, { password: "An0ther-one!" }));

        expect(error.status).toBe(400);
        expect(error.message).toBe("Invalid link!");
    });

    it("verifies an unverified account (owning the inbox proves the email)", async () => {
        const user = await createUser({ isVerified: false });
        const { token } = await issueToken(user._id, "reset-password");

        await password.resetPassword(user._id.toString(), token, { password: NEW_PASSWORD });

        expect((await User.findById(user._id))?.isVerified).toBe(true);
    });

    it("logs a RESET_PASSWORD activity", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");

        await password.resetPassword(user._id.toString(), token, { password: NEW_PASSWORD });

        expect(await Activity.countDocuments({ action: "RESET_PASSWORD" })).toBe(1);
    });

    it("changes nothing for an invalid link", async () => {
        const user = await createUser();

        await errorFrom(() => password.resetPassword(user._id.toString(), "f".repeat(64), { password: NEW_PASSWORD }));

        const saved = await User.findById(user._id);
        expect(await bcrypt.compare(TEST_PASSWORD, saved!.password!)).toBe(true);
    });

    it("can't reset another user's password with your own link", async () => {
        const me = await createUser();
        const victim = await createUser();
        const { token } = await issueToken(me._id, "reset-password");

        const error = await errorFrom(() => password.resetPassword(victim._id.toString(), token, { password: NEW_PASSWORD }));

        expect(error.status).toBe(400);
        expect(await bcrypt.compare(TEST_PASSWORD, (await User.findById(victim._id))!.password!)).toBe(true);
    });
});
