/**
 * GET /api/activities through the whole app: admins only, and safe paging values.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import { logActivity } from "@modules/activity/activity.service";
import { useTestDb } from "../../helpers/db";
import { authHeader } from "../../helpers/auth";
import { createUser } from "../../helpers/factories";

useTestDb();

describe("GET /api/activities", () => {
    it("gives an admin the 5 newest entries by default", async () => {
        const admin = await createUser({ isAdmin: true });
        for (let i = 0; i < 7; i++) await logActivity({ user: admin._id, action: "LOGGED_IN" });

        const res = await request(app).get("/api/activities").set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body.activities).toHaveLength(5);
        expect(res.body).toMatchObject({ total: 7, page: 1, limit: 5, totalPages: 2 });
    });

    it("answers 401 without a token, and 403 for a normal user", async () => {
        const user = await createUser();

        expect((await request(app).get("/api/activities")).status).toBe(401);
        expect((await request(app).get("/api/activities").set(authHeader(user))).status).toBe(403);
    });

    it.each([
        ["page=-1", { page: "-1" }, { page: 1 }],
        ["limit=0", { limit: "0" }, { limit: 5 }],
        ["limit=100000", { limit: "100000" }, { limit: 50 }],
    ])("turns %s into a safe value instead of failing", async (_label, query, expected) => {
        const admin = await createUser({ isAdmin: true });

        const res = await request(app).get("/api/activities").query(query).set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject(expected);
    });
});
