/**
 * The /api/auth routes through the whole app: status codes, response bodies and the
 * refresh-token cookie. The rules themselves are tested in auth.service.test.ts.
 *
 * request.agent(app) is a client that keeps cookies between requests, like a browser.
 */
import "../../helpers/mocks";
import { describe, it, expect, afterEach, vi } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import User from "@modules/users/user.model";
import { issueToken } from "@modules/verification/verificationToken.service";
import { sendEmail } from "@modules/email/email.client";
import { useTestDb } from "../../helpers/db";
import { createUser, TEST_PASSWORD } from "../../helpers/factories";
import { authHeader } from "../../helpers/auth";

useTestDb();

/** The Set-Cookie header for the refresh token, if the response set one. */
const refreshCookie = (res: request.Response) =>
    ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((cookie) => cookie.startsWith("refreshToken="));

const logIn = (agent: ReturnType<typeof request.agent>, email: string) =>
    agent.post("/api/auth/login").send({ email, password: TEST_PASSWORD });

describe("POST /api/auth/register", () => {
    it("answers 201 and sends the verification email", async () => {
        const res = await request(app)
            .post("/api/auth/register")
            .send({ username: "mo_medhat", email: "Mo@Example.com", password: "Passw0rd!" });

        expect(res.status).toBe(201);
        expect(res.body).toEqual({ message: "User registered successfully" });
        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(await User.exists({ email: "mo@example.com" })).toBeTruthy();
    });

    it("answers 400 with the invalid fields for a bad body, and creates nothing", async () => {
        const res = await request(app).post("/api/auth/register").send({ username: "m", email: "nope", password: "weak" });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Validation failed");
        expect(res.body.errors.map((e: { field: string }) => e.field)).toEqual(
            expect.arrayContaining(["username", "email", "password"]),
        );
        expect(await User.countDocuments()).toBe(0);
    });

    it("ignores an isAdmin field sent by the client", async () => {
        await request(app)
            .post("/api/auth/register")
            .send({ username: "sneaky", email: "sneaky@example.com", password: "Passw0rd!", isAdmin: true, isVerified: true });

        const user = await User.findOne({ email: "sneaky@example.com" });
        expect(user?.isAdmin).toBe(false);
        expect(user?.isVerified).toBe(false);
    });
});

describe("POST /api/auth/login", () => {
    it("answers 200 with the access token and the user's flags", async () => {
        await createUser({ email: "mo@example.com", username: "mo_medhat" });

        const res = await request(app).post("/api/auth/login").send({ email: "mo@example.com", password: TEST_PASSWORD });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ message: "Welcome back mo_medhat!", isAdmin: false, isBanned: false });
        expect(res.body.token).toEqual(expect.any(String));
        expect(JSON.stringify(res.body)).not.toContain("password");
    });

    it("sets the refresh token in an httpOnly cookie for 30 days", async () => {
        await createUser({ email: "mo@example.com" });

        const res = await request(app).post("/api/auth/login").send({ email: "mo@example.com", password: TEST_PASSWORD });

        const cookie = refreshCookie(res);
        expect(cookie).toBeDefined();
        expect(cookie).toMatch(/HttpOnly/i); // JavaScript in the page can't read it
        expect(cookie).toMatch(/Path=\//);
        expect(cookie).toMatch(/Max-Age=2592000/); // 30 days in seconds
    });

    it("answers 400 and sets no cookie for a wrong password", async () => {
        await createUser({ email: "mo@example.com" });

        const res = await request(app).post("/api/auth/login").send({ email: "mo@example.com", password: "Wr0ng-password!" });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Invalid email or password.");
        expect(refreshCookie(res)).toBeUndefined();
    });

    it("answers 403 { isBanned: true } for a banned user, and sets no cookie", async () => {
        await createUser({ email: "mo@example.com", isBanned: true });

        const res = await request(app).post("/api/auth/login").send({ email: "mo@example.com", password: TEST_PASSWORD });

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ message: "Your account is banned", isBanned: true });
        expect(refreshCookie(res)).toBeUndefined();
    });
});

describe("POST /api/auth/refresh-token", () => {
    it("answers a new access token when the login cookie is sent", async () => {
        await createUser({ email: "mo@example.com" });
        const browser = request.agent(app);
        await logIn(browser, "mo@example.com");

        const res = await browser.post("/api/auth/refresh-token");

        expect(res.status).toBe(200);
        expect(res.body.token).toEqual(expect.any(String));
    });

    it("answers 401 without the cookie", async () => {
        const res = await request(app).post("/api/auth/refresh-token");

        expect(res.status).toBe(401);
        expect(res.body.message).toBe("No refresh token provided!");
    });

    it("answers 403 once the user has been banned", async () => {
        const user = await createUser({ email: "mo@example.com" });
        const browser = request.agent(app);
        await logIn(browser, "mo@example.com");
        await User.findByIdAndUpdate(user._id, { isBanned: true });

        const res = await browser.post("/api/auth/refresh-token");

        expect(res.status).toBe(403);
        expect(res.body.isBanned).toBe(true);
    });
});

describe("POST /api/auth/logout", () => {
    it("clears the refresh cookie, so refreshing no longer works", async () => {
        await createUser({ email: "mo@example.com" });
        const browser = request.agent(app);
        await logIn(browser, "mo@example.com");

        const res = await browser.post("/api/auth/logout");

        expect(res.status).toBe(200);
        expect(refreshCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
        expect((await browser.post("/api/auth/refresh-token")).status).toBe(401);
    });

    it("answers 401 when there is no cookie to clear", async () => {
        const res = await request(app).post("/api/auth/logout");

        expect(res.status).toBe(401);
    });
});

describe("GET /api/auth/users/:userId/verify/:token", () => {
    it("verifies the account (the link from the email)", async () => {
        const user = await createUser({ isVerified: false });
        const { token } = await issueToken(user._id, "verify-email");

        const res = await request(app).get(`/api/auth/users/${user._id}/verify/${token}`);

        expect(res.status).toBe(200);
        expect(res.body.message).toBe("User verified successfully!");
        expect((await User.findById(user._id))?.isVerified).toBe(true);
    });

    it("answers 400 'Invalid link!' for a wrong token", async () => {
        const user = await createUser({ isVerified: false });

        const res = await request(app).get(`/api/auth/users/${user._id}/verify/wrong-token`);

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Invalid link!");
    });

    it("answers 404 for a mangled user id", async () => {
        const res = await request(app).get("/api/auth/users/not-an-id/verify/abc");

        expect(res.status).toBe(404);
    });
});

describe("POST /api/auth/users/:userId/resend-verification-token", () => {
    it("emails a new link", async () => {
        const user = await createUser({ isVerified: false });

        const res = await request(app).post(`/api/auth/users/${user._id}/resend-verification-token`);

        expect(res.status).toBe(200);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("answers 400 for an already verified user", async () => {
        const user = await createUser({ isVerified: true });

        const res = await request(app).post(`/api/auth/users/${user._id}/resend-verification-token`);

        expect(res.status).toBe(400);
    });
});

describe("protected routes and bans", () => {
    it("stop working for a banned user's token", async () => {
        const user = await createUser({ isBanned: true });

        const res = await request(app).get(`/api/profile/${user._id}`).set(authHeader(user));

        expect(res.status).toBe(403);
        expect(res.body.isBanned).toBe(true);
    });
});

describe("the refresh cookie in production", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("is sent over HTTPS only, and never with requests from other sites", async () => {
        vi.stubEnv("NODE_ENV", "production");
        await createUser({ email: "mo@example.com" });

        const res = await request(app).post("/api/auth/login").send({ email: "mo@example.com", password: TEST_PASSWORD });

        const cookie = refreshCookie(res)!;
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/Secure/i);
        expect(cookie).toMatch(/SameSite=Strict/i);
    });

    it("is cleared on logout with the same flags", async () => {
        vi.stubEnv("NODE_ENV", "production");

        const res = await request(app).post("/api/auth/logout").set("Cookie", "refreshToken=anything");

        const cookie = refreshCookie(res)!;
        expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
        expect(cookie).toMatch(/Secure/i);
        expect(cookie).toMatch(/SameSite=Strict/i);
    });
});
