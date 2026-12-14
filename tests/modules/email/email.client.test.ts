/**
 * The Brevo client wrapper. Here the Brevo SDK itself is replaced by a fake class,
 * so we can check what sendEmail asks Brevo to send and how it reports Brevo's errors.
 */
import { describe, it, expect, vi, afterEach } from "vitest";

// vi.hoisted: these exist before the (hoisted) vi.mock factory below runs.
const brevo = vi.hoisted(() => ({
    sendTransacEmail: vi.fn(),
    setApiKey: vi.fn(),
}));

vi.mock("@getbrevo/brevo", () => ({
    TransactionalEmailsApi: class {
        setApiKey = brevo.setApiKey;
        sendTransacEmail = brevo.sendTransacEmail;
    },
    TransactionalEmailsApiApiKeys: { apiKey: 0 },
    SendSmtpEmail: class {},
}));

import { sendEmail } from "@modules/email/email.client";

const options = { userEmail: "mo@example.com", subject: "Verify your email", htmlContent: "<p>hi</p>" };

/** An error shaped like the ones the Brevo SDK throws. */
const brevoError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status, response: { body: {} } });

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("sendEmail", () => {
    it("asks Brevo to send the message from the app's address to the user", async () => {
        brevo.sendTransacEmail.mockResolvedValue({ body: { messageId: "msg-1" } });

        await sendEmail({ ...options, senderName: "Wasfa" });

        expect(brevo.sendTransacEmail).toHaveBeenCalledTimes(1);
        expect(brevo.sendTransacEmail.mock.calls[0][0]).toEqual({
            sender: { email: "noreply@wasfa.test", name: "Wasfa" },
            to: [{ email: "mo@example.com" }],
            subject: "Verify your email",
            htmlContent: "<p>hi</p>",
        });
    });

    it("uses 'Wasfa' as the sender name when none is given", async () => {
        brevo.sendTransacEmail.mockResolvedValue({ body: { messageId: "msg-2" } });

        await sendEmail(options);

        expect(brevo.sendTransacEmail.mock.calls[0][0].sender.name).toBe("Wasfa");
    });

    it("authenticates with BREVO_API_KEY when it creates the client, then reuses that client", async () => {
        // The client is created once, on the first send of the process. Load a fresh copy of
        // the module so this test sees that first send, whatever ran before it.
        vi.resetModules();
        const fresh = await import("@modules/email/email.client");
        brevo.sendTransacEmail.mockResolvedValue({ body: { messageId: "msg-3" } });

        await fresh.sendEmail(options);
        await fresh.sendEmail(options);

        expect(brevo.setApiKey).toHaveBeenCalledTimes(1);
        expect(brevo.setApiKey).toHaveBeenCalledWith(0, "test-brevo-key");
        expect(brevo.sendTransacEmail).toHaveBeenCalledTimes(2);
    });

    it.each([
        [401, "Authentication failed. Please check your Brevo API key."],
        [400, "Bad request. Check your email parameters."],
        [403, "Permission denied. Verify your API key permissions."],
        [500, "Failed to send email: HTTP 500"],
    ])("turns a Brevo %i error into a clear message", async (status, message) => {
        brevo.sendTransacEmail.mockRejectedValue(brevoError(status));

        await expect(sendEmail(options)).rejects.toThrow(message);
    });

    it("refuses to send when BREVO_API_KEY is not set", async () => {
        vi.stubEnv("BREVO_API_KEY", "");

        await expect(sendEmail(options)).rejects.toThrow("BREVO_API_KEY environment variable is not set");
        expect(brevo.sendTransacEmail).not.toHaveBeenCalled();
    });

    it("refuses to send when APP_EMAIL_ADDRESS is not set", async () => {
        vi.stubEnv("APP_EMAIL_ADDRESS", "");

        await expect(sendEmail(options)).rejects.toThrow("APP_EMAIL_ADDRESS environment variable is not set");
        expect(brevo.sendTransacEmail).not.toHaveBeenCalled();
    });
});
