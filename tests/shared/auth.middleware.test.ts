/**
 * The auth middlewares, tested on a tiny Express app that has only them and a route
 * that echoes req.user. No database: the middlewares only read the token.
 */
import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { protectedRoute, optionalUser, adminRoute } from "@shared/middlewares/auth.middleware";
import { generateAccessToken } from "@modules/auth/auth.tokens";
import { httpLogger } from "@shared/middlewares/logger.middleware";

const app = express();
// Same as src/app.ts: the request logger runs first and gives every request req.log,
// which protectedRoute uses to log rejected tokens.
app.use(httpLogger);
const echoUser = (req: express.Request, res: express.Response) => {
    res.json({ user: req.user ?? null });
};
app.get("/protected", protectedRoute, echoUser);
app.get("/optional", optionalUser, echoUser);
app.get("/admin", adminRoute, echoUser);

const userId = "64b7f0c2a1b2c3d4e5f60718";
const userToken = generateAccessToken({ _id: userId, isAdmin: false, isBanned: false });
const adminToken = generateAccessToken({ _id: userId, isAdmin: true, isBanned: false });
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("protectedRoute", () => {
    it("lets a valid token through and puts its payload on req.user", async () => {
        const res = await request(app).get("/protected").set(bearer(userToken));

        expect(res.status).toBe(200);
        expect(res.body.user).toMatchObject({ _id: userId, isAdmin: false, isBanned: false });
    });

    it("answers 401 when there is no Authorization header", async () => {
        const res = await request(app).get("/protected");

        expect(res.status).toBe(401);
        expect(res.body.message).toBe("No token provided, access denied");
    });

    it("answers 401 when the header doesn't use the Bearer scheme", async () => {
        const res = await request(app).get("/protected").set("Authorization", `Token ${userToken}`);

        expect(res.status).toBe(401);
        expect(res.body.message).toBe("No token provided, access denied");
    });

    it("answers 401 for a garbage token", async () => {
        const res = await request(app).get("/protected").set(bearer("not.a.jwt"));

        expect(res.status).toBe(401);
        expect(res.body.message).toBe("invalid token , access denied.");
    });

    it("answers 401 for a token signed with another secret", async () => {
        const forged = jwt.sign({ _id: userId, isAdmin: true }, "someone-elses-secret");

        const res = await request(app).get("/protected").set(bearer(forged));

        expect(res.status).toBe(401);
    });

    it("answers 401 for an expired token", async () => {
        const expired = jwt.sign({ _id: userId, isAdmin: false }, "test-secret", { expiresIn: -10 });

        const res = await request(app).get("/protected").set(bearer(expired));

        expect(res.status).toBe(401);
    });

    it("answers 403 for a banned user's token, flagged so the app can show the banned page", async () => {
        const bannedToken = generateAccessToken({ _id: userId, isAdmin: false, isBanned: true });

        const res = await request(app).get("/protected").set(bearer(bannedToken));

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ message: "Your account is banned", isBanned: true });
    });

    it("answers 401 for 'Bearer ' with nothing after it", async () => {
        const res = await request(app).get("/protected").set("Authorization", "Bearer ");

        expect(res.status).toBe(401);
    });
});

describe("optionalUser", () => {
    it("lets an anonymous request through with no req.user", async () => {
        const res = await request(app).get("/optional");

        expect(res.status).toBe(200);
        expect(res.body.user).toBeNull();
    });

    it("sets req.user when a valid token is sent", async () => {
        const res = await request(app).get("/optional").set(bearer(userToken));

        expect(res.status).toBe(200);
        expect(res.body.user._id).toBe(userId);
    });

    it("answers 403 for a banned user's token on public pages too", async () => {
        const bannedToken = generateAccessToken({ _id: userId, isAdmin: false, isBanned: true });

        const res = await request(app).get("/optional").set(bearer(bannedToken));

        expect(res.status).toBe(403);
    });

    it("answers 401 for a bad token instead of treating the caller as anonymous", async () => {
        // So the client refreshes its token and retries, rather than silently getting the logged-out view.
        const res = await request(app).get("/optional").set(bearer("not.a.jwt"));

        expect(res.status).toBe(401);
    });
});

describe("adminRoute", () => {
    it("lets an admin through", async () => {
        const res = await request(app).get("/admin").set(bearer(adminToken));

        expect(res.status).toBe(200);
        expect(res.body.user.isAdmin).toBe(true);
    });

    it("answers 403 for a logged-in user who isn't an admin", async () => {
        const res = await request(app).get("/admin").set(bearer(userToken));

        expect(res.status).toBe(403);
        expect(res.body.message).toBe("admins only, Access denied");
    });

    it("answers 401 (not 403) when there is no token at all", async () => {
        const res = await request(app).get("/admin");

        expect(res.status).toBe(401);
    });

    it("decides from the token's isAdmin claim, not from the URL or anything else the client sends", async () => {
        // The token is the source of truth: a user promoted to admin needs a new token.
        const staleToken = generateAccessToken({ _id: userId, isAdmin: false });

        const res = await request(app).get("/admin").set(bearer(staleToken));

        expect(res.status).toBe(403);
    });
});
