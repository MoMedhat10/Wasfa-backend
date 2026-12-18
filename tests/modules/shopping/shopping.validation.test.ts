/**
 * What a client may send to add to or change the shopping list.
 */
import { describe, it, expect } from "vitest";
import { addItemsSchema, updateItemSchema } from "@modules/shopping/shopping.validation";

const messages = (result: { error?: { issues: { message: string }[] } }) => result.error?.issues.map((i) => i.message);

describe("addItemsSchema", () => {
    it("accepts items from a recipe or typed in, trimmed", () => {
        expect(addItemsSchema.parse({
            items: [{ name: "  rice ", quantity: " 2 cups ", recipeId: "6650f0c2a1b2c3d4e5f60718" }, { name: "eggs" }],
        })).toEqual({
            items: [{ name: "rice", quantity: "2 cups", recipeId: "6650f0c2a1b2c3d4e5f60718" }, { name: "eggs" }],
        });
    });

    it("needs at least one item, and takes at most 30 at a time", () => {
        expect(messages(addItemsSchema.safeParse({ items: [] }))).toEqual(["Add at least one item"]);
        const many = Array.from({ length: 31 }, (_, i) => ({ name: `item ${i}` }));
        expect(messages(addItemsSchema.safeParse({ items: many }))).toEqual(["Add at most 30 items at a time"]);
    });

    it("rejects a blank or overlong name, a long quantity, and a bad recipe id", () => {
        expect(messages(addItemsSchema.safeParse({ items: [{ name: "   " }] }))).toEqual(["Name is required"]);
        expect(messages(addItemsSchema.safeParse({ items: [{ name: "x".repeat(61) }] }))).toEqual(["Name cannot exceed 60 characters"]);
        expect(messages(addItemsSchema.safeParse({ items: [{ name: "rice", quantity: "1".repeat(41) }] }))).toEqual(["Quantity cannot exceed 40 characters"]);
        expect(messages(addItemsSchema.safeParse({ items: [{ name: "rice", recipeId: "abc" }] }))).toEqual(["Invalid ID"]);
    });
});

describe("updateItemSchema", () => {
    it("accepts a tick, a name or a quantity", () => {
        expect(updateItemSchema.parse({ checked: true })).toEqual({ checked: true });
        expect(updateItemSchema.parse({ name: " Basmati rice ", quantity: "1 kg" })).toEqual({ name: "Basmati rice", quantity: "1 kg" });
    });

    it("refuses a change that changes nothing", () => {
        expect(messages(updateItemSchema.safeParse({}))).toEqual(["Change the item's tick, name or quantity"]);
    });

    it("needs a real boolean for the tick", () => {
        expect(updateItemSchema.safeParse({ checked: "true" }).success).toBe(false);
    });
});
