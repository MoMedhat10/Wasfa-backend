/**
 * The email service builds each account email and hands it to the client.
 * The client (Brevo) is mocked by tests/helpers/mocks.ts, so nothing is really sent.
 */
import "../../helpers/mocks";
import { describe, it, expect, vi } from "vitest";
import { sendEmail } from "@modules/email/email.client";
import { sendVerificationEmail, sendPasswordResetEmail } from "@modules/email/email.service";

const recipient = { email: "mo@example.com", username: "mo_medhat", userId: "64b7f0c2a1b2c3d4e5f60718" };

/** The message object the service passed to sendEmail (first call). */
const sentMessage = () => vi.mocked(sendEmail).mock.calls[0][0];

describe("sendVerificationEmail", () => {
    it("sends exactly one email", async () => {
        await sendVerificationEmail(recipient, "abc123");

        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("sends it to the user, from Wasfa, with the 'Verify your email' subject", async () => {
        await sendVerificationEmail(recipient, "abc123");

        expect(sentMessage()).toMatchObject({
            userEmail: "mo@example.com",
            subject: "Verify your email",
            senderName: "Wasfa",
        });
    });

    it("includes the verify link for this user and token", async () => {
        await sendVerificationEmail(recipient, "abc123");

        expect(sentMessage().htmlContent).toContain(`/users/${recipient.userId}/verify/abc123`);
    });

    it("fails when the email client fails, so the caller can react", async () => {
        vi.mocked(sendEmail).mockRejectedValueOnce(new Error("Brevo is down"));

        await expect(sendVerificationEmail(recipient, "abc123")).rejects.toThrow("Brevo is down");
    });
});

describe("sendPasswordResetEmail", () => {
    it("sends it to the user with the 'Reset Password' subject", async () => {
        await sendPasswordResetEmail(recipient, "xyz789");

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(sentMessage()).toMatchObject({ userEmail: "mo@example.com", subject: "Reset Password", senderName: "Wasfa" });
    });

    it("includes the reset-password link for this user and token", async () => {
        await sendPasswordResetEmail(recipient, "xyz789");

        expect(sentMessage().htmlContent).toContain(`/users/${recipient.userId}/reset-password/xyz789`);
    });
});
