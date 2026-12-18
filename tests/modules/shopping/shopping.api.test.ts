/**
 * /api/shopping-list through the whole app: who may call what, and that a list is always the caller's own.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import { useTestDb } from "../../helpers/db";
import { authHeader } from "../../helpers/auth";
import { createRecipe, createUser } from "../../helpers/factories";

useTestDb();

describe("/api/shopping-list", () => {
    it("needs a signed-in user", async () => {
        expect((await request(app).get("/api/shopping-list")).status).toBe(401);
        expect((await request(app).post("/api/shopping-list/items").send({ items: [{ name: "rice" }] })).status).toBe(401);
        expect((await request(app).delete("/api/shopping-list")).status).toBe(401);
    });

    it("adds, ticks, removes and clears items", async () => {
        const user = await createUser();
        const recipe = await createRecipe({ name: "Koshari" });
        const auth = authHeader(user);

        const added = await request(app).post("/api/shopping-list/items").set(auth)
            .send({ items: [{ name: "rice", quantity: "2 cups", recipeId: String(recipe._id) }, { name: "eggs" }] });
        expect(added.status).toBe(200);
        expect(added.body.items.map((i: { name: string }) => i.name)).toEqual(["eggs", "rice"]);
        const [eggs, rice] = added.body.items;

        const ticked = await request(app).patch(`/api/shopping-list/items/${rice.id}`).set(auth).send({ checked: true });
        expect(ticked.body.items.find((i: { id: string }) => i.id === rice.id).checked).toBe(true);

        const cleared = await request(app).delete("/api/shopping-list?checked=true").set(auth);
        expect(cleared.body.items.map((i: { name: string }) => i.name)).toEqual(["eggs"]);

        const removed = await request(app).delete(`/api/shopping-list/items/${eggs.id}`).set(auth);
        expect(removed.body.items).toEqual([]);

        const list = await request(app).get("/api/shopping-list").set(auth);
        expect(list.body).toEqual({ items: [] });
    });

    it("clears everything without ?checked=true", async () => {
        const user = await createUser();
        await request(app).post("/api/shopping-list/items").set(authHeader(user)).send({ items: [{ name: "rice" }] });

        const res = await request(app).delete("/api/shopping-list").set(authHeader(user));

        expect(res.body.items).toEqual([]);
    });

    it("never shows or changes another user's list", async () => {
        const owner = await createUser();
        const stranger = await createUser();
        const added = await request(app).post("/api/shopping-list/items").set(authHeader(owner)).send({ items: [{ name: "rice" }] });
        const itemId = added.body.items[0].id;

        expect((await request(app).get("/api/shopping-list").set(authHeader(stranger))).body.items).toEqual([]);
        expect((await request(app).patch(`/api/shopping-list/items/${itemId}`).set(authHeader(stranger)).send({ checked: true })).status).toBe(404);
        expect((await request(app).delete(`/api/shopping-list/items/${itemId}`).set(authHeader(stranger))).status).toBe(404);
        expect((await request(app).get("/api/shopping-list").set(authHeader(owner))).body.items[0].checked).toBe(false);
    });

    it("answers 400 for a bad body or item id", async () => {
        const user = await createUser();

        expect((await request(app).post("/api/shopping-list/items").set(authHeader(user)).send({ items: [] })).status).toBe(400);
        expect((await request(app).patch("/api/shopping-list/items/abc").set(authHeader(user)).send({ checked: true })).status).toBe(400);
        expect((await request(app).delete("/api/shopping-list/items/abc").set(authHeader(user))).status).toBe(400);
        expect((await request(app).patch("/api/shopping-list/items/6650f0c2a1b2c3d4e5f60718").set(authHeader(user)).send({})).status).toBe(400);
    });
});
