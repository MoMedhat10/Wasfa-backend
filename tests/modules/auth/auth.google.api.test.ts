/**
 * POST /api/auth/google through the whole app. Google itself is faked by helpers/mocks:
 * verifyGoogleIdToken answers googleProfile() unless a test picks another account.
 */
import { googleProfile } from "../../helpers/mocks";
import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import User from "@modules/users/user.model";
import { verifyGoogleIdToken } from "@shared/integrations/google";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createUser, TEST_PASSWORD } from "../../helpers/factories";

useTestDb();

const refreshCookie = (res: request.Response) =>
    ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((cookie) => cookie.startsWith("refreshToken="));

const signInWithGoogle = () => request(app).post("/api/auth/google").send({ credential: "google-id-token" });

describe("POST /api/auth/google", () => {
    it("creates a verified, password-less account on the first sign-in and starts a session", async () => {
        const res = await signInWithGoogle();

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ isNewUser: true, isAdmin: false, isBanned: false, token: expect.any(String) });
        expect(refreshCookie(res)).toMatch(/HttpOnly/);
        expect(verifyGoogleIdToken).toHaveBeenCalledWith("google-id-token");

        const user = await User.findOne({ email: "mo@gmail.com" });
        expect(user).toMatchObject({ googleId: "google-sub-123", isVerified: true, username: "Mo_Medhat" });
        expect(user!.password).toBeFalsy();
        expect(user!.avatar).toBe("https://lh3.googleusercontent.com/a/mo.png");
    });

    it("signs the same Google account back in without creating another user", async () => {
        await signInWithGoogle();
        const res = await signInWithGoogle();

        expect(res.status).toBe(200);
        expect(res.body.isNewUser).toBe(false);
        expect(await User.countDocuments({ email: "mo@gmail.com" })).toBe(1);
    });

    it("links a verified password account with the same email and keeps its password", async () => {
        const user = await createUser({ email: "mo@gmail.com" });

        const res = await signInWithGoogle();

        expect(res.status).toBe(200);
        expect(res.body.isNewUser).toBe(false);
        expect((await User.findById(user._id))!.googleId).toBe("google-sub-123");
        const login = await request(app).post("/api/auth/login").send({ email: "mo@gmail.com", password: TEST_PASSWORD });
        expect(login.status).toBe(200);
    });

    it("keeps working after the access token expires: the refresh cookie renews it", async () => {
        const agent = request.agent(app);
        await agent.post("/api/auth/google").send({ credential: "google-id-token" });

        const res = await agent.post("/api/auth/refresh-token");

        expect(res.status).toBe(200);
        expect(res.body.token).toEqual(expect.any(String));
    });

    it("answers 403 { isBanned: true } for a banned account, and sets no cookie", async () => {
        await createUser({ email: "mo@gmail.com", googleId: "google-sub-123", isBanned: true });

        const res = await signInWithGoogle();

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ message: "Your account is banned", isBanned: true });
        expect(refreshCookie(res)).toBeUndefined();
    });

    it("answers 400 when Google hasn't verified the email, and creates nothing", async () => {
        vi.mocked(verifyGoogleIdToken).mockResolvedValueOnce(googleProfile({ emailVerified: false }));

        const res = await signInWithGoogle();

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Your Google email is not verified.");
        expect(await User.exists({ email: "mo@gmail.com" })).toBeNull();
    });

    it("answers 401 for a credential Google doesn't vouch for", async () => {
        vi.mocked(verifyGoogleIdToken).mockRejectedValueOnce(new HttpError(401, "Invalid Google credential."));

        const res = await signInWithGoogle();

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ message: "Invalid Google credential." });
    });

    it("answers 400 with the validation errors when the credential is missing", async () => {
        const res = await request(app).post("/api/auth/google").send({});

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Validation failed");
        expect(verifyGoogleIdToken).not.toHaveBeenCalled();
    });
});

describe("POST /api/auth/login for a Google-only account", () => {
    it("answers the usual 400, without revealing how the account signs in", async () => {
        await createUser({ email: "mo@gmail.com", googleId: "google-sub-123", password: null });

        const res = await request(app).post("/api/auth/login").send({ email: "mo@gmail.com", password: "Whatever1!" });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ message: "Invalid email or password." });
    });
});
