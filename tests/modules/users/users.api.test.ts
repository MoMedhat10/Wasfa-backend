/**
 * The /api/users and /api/profile routes through the whole app. The rules themselves are tested
 * in users.service.test.ts; here: who may call what, status codes, and the query string.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import User from "@modules/users/user.model";
import { useTestDb } from "../../helpers/db";
import { authHeader } from "../../helpers/auth";
import { createUser } from "../../helpers/factories";

useTestDb();

// ---------------------------------------------------------------------------

describe("GET /api/profile/:id", () => {
    it("gives the owner their profile (200), without the password", async () => {
        const user = await createUser({ username: "mona" });

        const res = await request(app).get(`/api/profile/${user._id}`).set(authHeader(user));

        expect(res.status).toBe(200);
        expect(res.body.username).toBe("mona");
        expect(res.body).not.toHaveProperty("password");
    });

    it("answers 401 without a token", async () => {
        const user = await createUser();

        const res = await request(app).get(`/api/profile/${user._id}`);

        expect(res.status).toBe(401);
    });

    it("answers 403 for someone else's profile", async () => {
        const owner = await createUser();
        const other = await createUser();

        const res = await request(app).get(`/api/profile/${owner._id}`).set(authHeader(other));

        expect(res.status).toBe(403);
    });

    it("answers 400 for an id that isn't an ObjectId", async () => {
        const user = await createUser();

        const res = await request(app).get("/api/profile/not-an-id").set(authHeader(user));

        expect(res.status).toBe(400);
    });
});

// ---------------------------------------------------------------------------

describe("DELETE /api/profile/:id", () => {
    it("lets an admin delete a user", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();

        const res = await request(app).delete(`/api/profile/${user._id}`).set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: "User deleted", id: user._id.toString() });
        expect(await User.findById(user._id)).toBeNull();
    });

    it("answers 401 without a token", async () => {
        const user = await createUser();

        const res = await request(app).delete(`/api/profile/${user._id}`);

        expect(res.status).toBe(401);
        expect(await User.findById(user._id)).not.toBeNull();
    });

    it("answers 403 for a normal user, even on their own account", async () => {
        const user = await createUser();

        const res = await request(app).delete(`/api/profile/${user._id}`).set(authHeader(user));

        expect(res.status).toBe(403);
        expect(await User.findById(user._id)).not.toBeNull();
    });

    it("answers 403 when the target is an admin", async () => {
        const admin = await createUser({ isAdmin: true });
        const otherAdmin = await createUser({ isAdmin: true });

        const res = await request(app).delete(`/api/profile/${otherAdmin._id}`).set(authHeader(admin));

        expect(res.status).toBe(403);
        expect(res.body.message).toBe("Cannot delete an admin");
    });

    it("answers 404 for a user that doesn't exist", async () => {
        const admin = await createUser({ isAdmin: true });

        const res = await request(app).delete("/api/profile/6650f0c2a1b2c3d4e5f60718").set(authHeader(admin));

        expect(res.status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("GET /api/users", () => {
    it("lists users for an admin", async () => {
        const admin = await createUser({ isAdmin: true });
        await createUser();

        const res = await request(app).get("/api/users").set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ page: 1, limit: 10, total: 2, totalPages: 1 });
        expect(res.body.users[0]).not.toHaveProperty("password");
    });

    it("answers 401 without a token, and 403 for a normal user", async () => {
        const user = await createUser();

        expect((await request(app).get("/api/users")).status).toBe(401);
        expect((await request(app).get("/api/users").set(authHeader(user))).status).toBe(403);
    });

    it("passes search, role and status through to the filter", async () => {
        const admin = await createUser({ isAdmin: true, username: "the_admin" });
        await createUser({ username: "banned_bob", isBanned: true });
        await createUser({ username: "bob" });

        const res = await request(app)
            .get("/api/users")
            .query({ search: "BOB", role: "user", status: "banned" })
            .set(authHeader(admin));

        expect(res.body.users.map((u: { username: string }) => u.username)).toEqual(["banned_bob"]);
    });

    it.each([
        ["page=-1", { page: "-1" }, { page: 1 }],
        ["page=0", { page: "0" }, { page: 1 }],
        ["page=abc", { page: "abc" }, { page: 1 }],
        ["limit=0", { limit: "0" }, { limit: 10 }],
        ["limit=-5", { limit: "-5" }, { limit: 10 }],
        ["limit=100000", { limit: "100000" }, { limit: 100 }],
    ])("turns %s into a safe value instead of failing", async (_label, query, expected) => {
        const admin = await createUser({ isAdmin: true });

        const res = await request(app).get("/api/users").query(query).set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject(expected);
    });

    it.each([
        ["regex characters", "?search=("],
        ["a repeated search", "?search=a&search=b"],
        ["an object search", "?search[$ne]=x"],
    ])("answers 200, not 500, for %s", async (_label, queryString) => {
        const admin = await createUser({ isAdmin: true });

        const res = await request(app).get(`/api/users${queryString}`).set(authHeader(admin));

        expect(res.status).toBe(200);
    });
});

// ---------------------------------------------------------------------------

describe("PUT /api/users/toggle-ban/:id", () => {
    it("bans, then unbans, a user", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();

        const ban = await request(app).put(`/api/users/toggle-ban/${user._id}`).set(authHeader(admin));
        const unban = await request(app).put(`/api/users/toggle-ban/${user._id}`).set(authHeader(admin));

        expect(ban.status).toBe(200);
        expect(ban.body).toEqual({ message: "User banned successfully", isBanned: true });
        expect(unban.body).toEqual({ message: "User unbanned successfully", isBanned: false });
    });

    it("answers 401 without a token, and 403 for a normal user", async () => {
        const user = await createUser();
        const target = await createUser();

        expect((await request(app).put(`/api/users/toggle-ban/${target._id}`)).status).toBe(401);
        expect((await request(app).put(`/api/users/toggle-ban/${target._id}`).set(authHeader(user))).status).toBe(403);
        expect((await User.findById(target._id))?.isBanned).toBe(false);
    });

    it("answers 403 for an admin target", async () => {
        const admin = await createUser({ isAdmin: true });
        const otherAdmin = await createUser({ isAdmin: true });

        const res = await request(app).put(`/api/users/toggle-ban/${otherAdmin._id}`).set(authHeader(admin));

        expect(res.status).toBe(403);
        expect(res.body.message).toBe("Cannot ban an admin");
    });

    it("answers 400 for an id that isn't an ObjectId", async () => {
        const admin = await createUser({ isAdmin: true });

        const res = await request(app).put("/api/users/toggle-ban/123").set(authHeader(admin));

        expect(res.status).toBe(400);
    });
});
