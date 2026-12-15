/**
 * The Google ID token wrapper. Every other test fakes this whole file; here the library's
 * verifyIdToken is replaced instead, to check what is asked of it and how its answers map.
 */
import { describe, it, expect, vi } from "vitest";

const verifyIdToken = vi.hoisted(() => vi.fn());

vi.mock("google-auth-library", () => ({
    OAuth2Client: vi.fn().mockImplementation(function () { return { verifyIdToken }; }),
}));

import { verifyGoogleIdToken } from "@shared/integrations/google";
import { HttpError } from "@shared/errors/HttpError";

const ticket = (payload: object | undefined) => ({ getPayload: () => payload });

describe("verifyGoogleIdToken", () => {
    it("checks the token against our client ID and returns the profile", async () => {
        verifyIdToken.mockResolvedValue(ticket({
            sub: "123", email: "Mo@Gmail.com", email_verified: true, name: "Mo", picture: "https://pic",
        }));

        const profile = await verifyGoogleIdToken("id-token");

        expect(verifyIdToken).toHaveBeenCalledWith({ idToken: "id-token", audience: "test-client-id.apps.googleusercontent.com" });
        expect(profile).toEqual({
            googleId: "123", email: "mo@gmail.com", emailVerified: true, isGoogleManagedEmail: true, name: "Mo", picture: "https://pic",
        });
    });

    it("fills in what Google left out", async () => {
        verifyIdToken.mockResolvedValue(ticket({ sub: "123", email: "mo@gmail.com", given_name: "Mo" }));

        expect(await verifyGoogleIdToken("id-token")).toEqual({
            googleId: "123", email: "mo@gmail.com", emailVerified: false, isGoogleManagedEmail: true, name: "Mo", picture: null,
        });

        verifyIdToken.mockResolvedValue(ticket({ sub: "123", email: "mo@gmail.com" }));
        expect((await verifyGoogleIdToken("id-token")).name).toBe("");
    });

    it("answers 401 when the library rejects the token", async () => {
        verifyIdToken.mockRejectedValue(new Error("Token used too late"));

        const error = await verifyGoogleIdToken("id-token").catch((e) => e);

        expect(error).toBeInstanceOf(HttpError);
        expect(error.status).toBe(401);
        expect(error.message).toBe("Invalid Google credential.");
    });

    it.each([undefined, { email: "mo@gmail.com" }, { sub: "123" }])("answers 401 for an incomplete payload %j", async (payload) => {
        verifyIdToken.mockResolvedValue(ticket(payload));

        await expect(verifyGoogleIdToken("id-token")).rejects.toMatchObject({ status: 401 });
    });
});

describe("isGoogleManagedEmail", () => {
    it.each([
        [{ email: "mo@gmail.com" }, true],
        [{ email: "mo@googlemail.com" }, true],
        [{ email: "mo@company.io", hd: "company.io" }, true],
        [{ email: "mo@company.io" }, false],
        [{ email: "mo@gmail.com.evil.io" }, false],
    ])("is right for %j", async (claims, expected) => {
        verifyIdToken.mockResolvedValue(ticket({ sub: "123", email_verified: true, ...claims }));

        expect((await verifyGoogleIdToken("id-token")).isGoogleManagedEmail).toBe(expected);
    });
});
