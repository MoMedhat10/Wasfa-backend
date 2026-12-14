/**
 * The admin dashboard totals: the service against a real (in-memory) database, and the route.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import { getDashboardCounts } from "@modules/stats/stats.service";
import { useTestDb } from "../../helpers/db";
import { authHeader } from "../../helpers/auth";
import { createComment, createRecipe, createSubscription, createUser } from "../../helpers/factories";

useTestDb();

describe("getDashboardCounts", () => {
    it("is all zeros for an empty database", async () => {
        expect(await getDashboardCounts()).toEqual({ usersCount: 0, recipesCount: 0, commentsCount: 0, subscriptionsCount: 0 });
    });

    it("counts users, recipes, comments and active subscriptions", async () => {
        const recipe = await createRecipe();
        await createRecipe();
        const user = await createUser({ plan: "PRO" }); // 1 user, 1 active subscription
        await createComment({ user, recipe }); // reuses the user and recipe
        const lapsed = await createUser(); // 2nd user
        await createSubscription({ user: lapsed, status: "canceled" }); // not counted

        expect(await getDashboardCounts()).toEqual({
            usersCount: 2,
            recipesCount: 2,
            commentsCount: 1,
            subscriptionsCount: 1,
        });
    });
});

describe("GET /api/stats", () => {
    it("gives an admin the totals", async () => {
        const admin = await createUser({ isAdmin: true });

        const res = await request(app).get("/api/stats").set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ usersCount: 1, recipesCount: 0, commentsCount: 0, subscriptionsCount: 0 });
    });

    it("answers 401 without a token, and 403 for a normal user", async () => {
        const user = await createUser();

        expect((await request(app).get("/api/stats")).status).toBe(401);
        expect((await request(app).get("/api/stats").set(authHeader(user))).status).toBe(403);
    });
});
