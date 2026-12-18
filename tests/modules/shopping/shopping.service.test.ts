/**
 * The shopping list rules: merging by name, ticked items coming back, the size cap, and clearing.
 */
import { describe, it, expect } from "vitest";
import * as shopping from "@modules/shopping/shopping.service";
import ShoppingList from "@modules/shopping/shoppingList.model";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createRecipe, createUser } from "../../helpers/factories";

useTestDb();

const newUserId = async () => (await createUser())._id.toString();

async function errorFrom(fn: () => Promise<unknown>): Promise<HttpError> {
    try {
        await fn();
    } catch (err) {
        return err as HttpError;
    }
    throw new Error("expected an error");
}

describe("getList", () => {
    it("is empty for a user who has never added anything, without creating a list", async () => {
        const userId = await newUserId();

        expect(await shopping.getList(userId)).toEqual([]);
        expect(await ShoppingList.countDocuments()).toBe(0);
    });
});

describe("addItems", () => {
    it("adds items newest first, with the recipe they're for", async () => {
        const userId = await newUserId();
        const recipe = await createRecipe({ name: "Koshari" });

        const items = await shopping.addItems(userId, {
            items: [{ name: "rice", quantity: "2 cups", recipeId: String(recipe._id) }, { name: "lentils" }],
        });

        expect(items).toEqual([
            { id: expect.any(String), name: "lentils", quantity: "", recipes: [], checked: false },
            { id: expect.any(String), name: "rice", quantity: "2 cups", recipes: [{ id: String(recipe._id), name: "Koshari" }], checked: false },
        ]);
    });

    it("merges the same ingredient from another recipe, in any case", async () => {
        const userId = await newUserId();
        const koshari = await createRecipe({ name: "Koshari" });
        const pilaf = await createRecipe({ name: "Pilaf" });
        await shopping.addItems(userId, { items: [{ name: "rice", quantity: "2 cups", recipeId: String(koshari._id) }] });

        const items = await shopping.addItems(userId, { items: [{ name: "Rice", quantity: "1 cup", recipeId: String(pilaf._id) }] });

        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({ name: "rice", quantity: "2 cups + 1 cup", recipes: [{ name: "Koshari" }, { name: "Pilaf" }] });
    });

    it("doesn't list the same recipe twice, or add an empty amount", async () => {
        const userId = await newUserId();
        const recipe = await createRecipe();
        await shopping.addItems(userId, { items: [{ name: "salt", recipeId: String(recipe._id) }] });

        const [item] = await shopping.addItems(userId, { items: [{ name: "salt", recipeId: String(recipe._id) }] });

        expect(item.quantity).toBe("");
        expect(item.recipes).toHaveLength(1);
    });

    it("takes the new amount when the item had none", async () => {
        const userId = await newUserId();
        await shopping.addItems(userId, { items: [{ name: "eggs" }] });

        const [item] = await shopping.addItems(userId, { items: [{ name: "eggs", quantity: "6" }] });

        expect(item.quantity).toBe("6");
    });

    it("puts a ticked-off item back on the list with the new amount", async () => {
        const userId = await newUserId();
        const [old] = await shopping.addItems(userId, { items: [{ name: "milk", quantity: "1 l" }] });
        await shopping.updateItem(userId, old.id, { checked: true });

        const [item] = await shopping.addItems(userId, { items: [{ name: "milk", quantity: "2 cups" }] });

        expect(item).toMatchObject({ checked: false, quantity: "2 cups", recipes: [] });
    });

    it("keeps a recipe that no longer exists from being linked", async () => {
        const userId = await newUserId();

        const [item] = await shopping.addItems(userId, { items: [{ name: "rice", recipeId: "6650f0c2a1b2c3d4e5f60718" }] });

        expect(item.recipes).toEqual([]);
    });

    it("refuses to go past the item limit", async () => {
        const userId = await newUserId();
        await ShoppingList.create({
            user: userId,
            items: Array.from({ length: shopping.MAX_ITEMS }, (_, i) => ({ name: `item ${i}` })),
        });

        const error = await errorFrom(() => shopping.addItems(userId, { items: [{ name: "one more" }] }));

        expect(error.status).toBe(400);
        expect(error.message).toMatch(/full \(150 items\)/);
        expect((await ShoppingList.findOne({ user: userId }))!.items).toHaveLength(shopping.MAX_ITEMS);
    });
});

describe("updateItem and removeItem", () => {
    it("ticks, renames and changes the amount of an item", async () => {
        const userId = await newUserId();
        const [item] = await shopping.addItems(userId, { items: [{ name: "rice" }] });

        const [updated] = await shopping.updateItem(userId, item.id, { checked: true, name: "basmati rice", quantity: "1 kg" });

        expect(updated).toMatchObject({ id: item.id, checked: true, name: "basmati rice", quantity: "1 kg" });
    });

    it("removes an item", async () => {
        const userId = await newUserId();
        const [, rice] = await shopping.addItems(userId, { items: [{ name: "rice" }, { name: "eggs" }] });

        expect((await shopping.removeItem(userId, rice.id)).map(i => i.name)).toEqual(["eggs"]);
    });

    it("gives 404 for an item that isn't on the caller's list", async () => {
        const owner = await newUserId();
        const stranger = await newUserId();
        const [item] = await shopping.addItems(owner, { items: [{ name: "rice" }] });

        expect((await errorFrom(() => shopping.updateItem(stranger, item.id, { checked: true }))).status).toBe(404);
        expect((await errorFrom(() => shopping.removeItem(stranger, item.id))).status).toBe(404);
        expect((await errorFrom(() => shopping.updateItem(owner, "6650f0c2a1b2c3d4e5f60718", { checked: true }))).status).toBe(404);
    });
});

describe("clearItems", () => {
    it("takes off only what's ticked, or everything", async () => {
        const userId = await newUserId();
        const [eggs] = await shopping.addItems(userId, { items: [{ name: "rice" }, { name: "eggs" }] });
        await shopping.updateItem(userId, eggs.id, { checked: true });

        expect((await shopping.clearItems(userId, { checkedOnly: true })).map(i => i.name)).toEqual(["rice"]);
        expect(await shopping.clearItems(userId, { checkedOnly: false })).toEqual([]);
    });

    it("is a no-op for a user without a list", async () => {
        expect(await shopping.clearItems(await newUserId(), { checkedOnly: false })).toEqual([]);
    });
});
