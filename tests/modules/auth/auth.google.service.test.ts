/**
 * googleLogin's account rules: find, link or create, and the takeover guard.
 * Google is faked by helpers/mocks.
 */
import { googleProfile } from "../../helpers/mocks";
import { describe, it, expect, vi } from "vitest";
import User from "@modules/users/user.model";
import Activity from "@modules/activity/activity.model";
import VerificationToken from "@modules/verification/verificationToken.model";
import { issueToken } from "@modules/verification/verificationToken.service";
import { verifyGoogleIdToken } from "@shared/integrations/google";
import * as auth from "@modules/auth/auth.service";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createUser } from "../../helpers/factories";

useTestDb();

const credential = { credential: "google-id-token" };

describe("googleLogin", () => {
    it("creates the account, logs the registration and the login", async () => {
        const { user, isNewUser, accessToken, refreshToken } = await auth.googleLogin(credential);

        expect(isNewUser).toBe(true);
        expect(accessToken).toEqual(expect.any(String));
        expect(refreshToken).toEqual(expect.any(String));
        const actions = (await Activity.find({ user: user._id })).map((a) => a.action);
        expect(actions).toEqual(expect.arrayContaining(["REGISTERED_USER", "LOGGED_IN"]));
    });

    it("finds the account by its Google id even after the Gmail address changed", async () => {
        const existing = await createUser({ email: "old@gmail.com", googleId: "google-sub-123", password: null });

        const { user, isNewUser } = await auth.googleLogin(credential);

        expect(isNewUser).toBe(false);
        expect(user._id).toEqual(existing._id);
    });

    it("keeps an avatar the account already has when linking", async () => {
        const existing = await createUser({ email: "mo@gmail.com" });
        await User.updateOne({ _id: existing._id }, { avatar: "https://example.com/mine.png" });

        await auth.googleLogin(credential);

        expect((await User.findById(existing._id))!.avatar).toBe("https://example.com/mine.png");
    });

    it("takes over an unverified password account: drops its password and pending verify links", async () => {
        const squatter = await createUser({ email: "mo@gmail.com", isVerified: false });
        await issueToken(squatter._id, "verify-email");

        await auth.googleLogin(credential);

        const saved = (await User.findById(squatter._id))!;
        expect(saved.isVerified).toBe(true);
        expect(saved.password).toBeFalsy();
        expect(saved.googleId).toBe("google-sub-123");
        expect(await VerificationToken.countDocuments({ userId: squatter._id })).toBe(0);
    });

    it("increments tokenVersion when it drops a squatter's password, ending their sessions", async () => {
        const squatter = await createUser({ email: "mo@gmail.com", isVerified: false });

        await auth.googleLogin(credential);

        expect((await User.findById(squatter._id))!.tokenVersion).toBe(1);
    });

    it("refuses a banned account with 403 before changing anything about it", async () => {
        const banned = await createUser({ email: "mo@gmail.com", isVerified: false, isBanned: true });

        const error = await auth.googleLogin(credential).catch((e) => e);

        expect(error.status).toBe(403);
        const saved = (await User.findById(banned._id))!;
        expect(saved.googleId).toBeUndefined();
        expect(saved.password).toBeTruthy();
        expect(saved.isVerified).toBe(false);
    });

    it("won't link an existing account when Google doesn't manage the email (409, account unchanged)", async () => {
        const alice = await createUser({ email: "alice@company.io" });
        vi.mocked(verifyGoogleIdToken).mockResolvedValueOnce(googleProfile({ email: "alice@company.io", isGoogleManagedEmail: false }));

        const error = await auth.googleLogin(credential).catch((e) => e);

        expect(error.status).toBe(409);
        expect(error.message).toMatch(/sign in with your email and password/i);
        expect((await User.findById(alice._id))!.googleId).toBeUndefined();
    });

    it("still creates a new account for an email Google doesn't manage", async () => {
        vi.mocked(verifyGoogleIdToken).mockResolvedValueOnce(googleProfile({ email: "new@company.io", isGoogleManagedEmail: false }));

        const { isNewUser } = await auth.googleLogin(credential);

        expect(isNewUser).toBe(true);
    });

    it("refuses with 409 when the email is linked to another Google account", async () => {
        await createUser({ email: "mo@gmail.com", googleId: "someone-else" });

        const error = await auth.googleLogin(credential).catch((e) => e);

        expect(error).toBeInstanceOf(HttpError);
        expect(error.status).toBe(409);
    });

    it("recovers when another request created the account a moment earlier", async () => {
        const realCreate = User.create.bind(User);
        vi.spyOn(User, "create").mockImplementationOnce((async (doc: Record<string, unknown>) => {
            // The other request wins the race, then our insert hits the unique email index.
            await realCreate({ ...doc } as never);
            return realCreate({ ...doc } as never);
        }) as never);

        const { user, isNewUser } = await auth.googleLogin(credential);

        expect(isNewUser).toBe(false);
        expect(user.email).toBe("mo@gmail.com");
        expect(await User.countDocuments({ email: "mo@gmail.com" })).toBe(1);
    });

    it("passes other database errors on", async () => {
        vi.spyOn(User, "create").mockRejectedValueOnce(new Error("db down") as never);

        await expect(auth.googleLogin(credential)).rejects.toThrow("db down");
    });

    it("uses the email when Google gives no name", async () => {
        vi.mocked(verifyGoogleIdToken).mockResolvedValueOnce(googleProfile({ name: "", email: "sara.cooks@gmail.com" }));

        const { user } = await auth.googleLogin(credential);

        expect(user.username).toBe("sara_cooks");
    });
});

describe("toUsername", () => {
    it.each([
        ["Mo Medhat", "Mo_Medhat"],
        ["José Álvarez", "Jose_Alvarez"],
        ["  a.b--c  ", "a_b_c"],
        ["A very long display name indeed", "A_very_long_display"],
    ])("turns %j into %j", (name, expected) => {
        expect(auth.toUsername(name, "x@gmail.com")).toBe(expected);
    });

    it("uses the email when the name has nothing Latin in it", () => {
        expect(auth.toUsername("محمد", "mo.medhat@gmail.com")).toBe("mo_medhat");
    });

    it("falls back to a random name when neither name nor email gives one", () => {
        expect(auth.toUsername("محمد", "م@gmail.com")).toMatch(/^user_[0-9a-f]{6}$/);
    });

    it("always fits registerSchema's username rule", () => {
        for (const name of ["محمد مدحت", "_", "Ünïcödé", "a".repeat(50), "x_y_z_ ".repeat(10)]) {
            expect(auth.toUsername(name, "x@gmail.com")).toMatch(/^[a-zA-Z0-9_]{2,20}$/);
        }
    });
});
