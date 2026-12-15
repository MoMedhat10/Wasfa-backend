/**
 * Fakes for the outside services, so no test ever sends an email, uploads an image
 * or talks to Stripe.
 *
 * EMAIL and CLOUDINARY — import this file FIRST in a test file:
 *
 *   import "../../helpers/mocks";                     // must come before the code under test
 *   import { sendEmail } from "@modules/email/email.client";   // ← now the fake
 *
 *   expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ userEmail: "mo@example.com" }));
 *
 * The vi.mock calls below replace those modules for everything the test file imports.
 * Defaults: sendEmail resolves; uploads resolve to a fake image. Override per test with
 * vi.mocked(sendEmail).mockRejectedValueOnce(new Error("Brevo down")).
 *
 * GOOGLE — verifyGoogleIdToken is faked too: by default every credential is a verified Google
 * account (googleProfile()). Pick the account per test with
 * vi.mocked(verifyGoogleIdToken).mockResolvedValueOnce(googleProfile({ email: "x@gmail.com" })).
 *
 * STRIPE — call mockStripe() inside the test (or a beforeEach); it spies on the methods
 * the billing code uses and returns the spies, so a test can set answers and check calls.
 */
import { vi } from "vitest";
import { stripe } from "@modules/billing/stripe.client";
import type { GoogleProfile } from "@shared/integrations/google";

vi.mock("@modules/email/email.client", () => ({
    sendEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@shared/integrations/cloudinary", () => ({
    cloudinaryUploadImage: vi.fn().mockImplementation(async (path: string) => ({
        secure_url: `https://res.cloudinary.test/${path.split(/[\\/]/).pop()}`,
        public_id: `test/${path.split(/[\\/]/).pop()}`,
    })),
    cloudinaryRemoveImage: vi.fn().mockResolvedValue({ result: "ok" }),
    cloudinaryRemoveImages: vi.fn().mockResolvedValue({ deleted: {} }),
}));

/** A verified Google account as verifyGoogleIdToken returns it; override any field. */
export function googleProfile(overrides: Partial<GoogleProfile> = {}): GoogleProfile {
    return {
        googleId: "google-sub-123",
        email: "mo@gmail.com",
        emailVerified: true,
        isGoogleManagedEmail: true,
        name: "Mo Medhat",
        picture: "https://lh3.googleusercontent.com/a/mo.png",
        ...overrides,
    };
}

vi.mock("@shared/integrations/google", () => ({
    verifyGoogleIdToken: vi.fn().mockImplementation(async () => googleProfile()),
}));

/**
 * Spies on every Stripe method the app calls. Each spy fails loudly if a test reaches it
 * without giving it an answer first, so a missing mock can never fall through to the
 * real Stripe API.
 *
 *   const s = mockStripe();
 *   s.customersCreate.mockResolvedValue({ id: "cus_123" } as any);
 */
export function mockStripe() {
    const unexpected = (name: string) => () => {
        throw new Error(`Stripe ${name} was called but the test gave it no answer`);
    };

    return {
        pricesList: vi.spyOn(stripe.prices, "list").mockImplementation(unexpected("prices.list")),
        customersCreate: vi.spyOn(stripe.customers, "create").mockImplementation(unexpected("customers.create")),
        checkoutSessionsCreate: vi.spyOn(stripe.checkout.sessions, "create").mockImplementation(unexpected("checkout.sessions.create")),
        billingPortalSessionsCreate: vi.spyOn(stripe.billingPortal.sessions, "create").mockImplementation(unexpected("billingPortal.sessions.create")),
        subscriptionsRetrieve: vi.spyOn(stripe.subscriptions, "retrieve").mockImplementation(unexpected("subscriptions.retrieve")),
        subscriptionsCancel: vi.spyOn(stripe.subscriptions, "cancel").mockImplementation(unexpected("subscriptions.cancel")),
    };
}
