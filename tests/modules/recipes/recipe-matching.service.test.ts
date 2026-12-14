/**
 * "What can I cook with what I have?" and the ingredient suggestions, against a real (in-memory) database.
 * The word matching itself (ingredientName, termPattern, …) is tested in ingredients.test.ts.
 */
import "../../helpers/mocks";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { Types } from "mongoose";
import Recipe from "@modules/recipes/recipe.model";
import { findMatches, getIngredientSuggestions } from "@modules/recipes/recipe-matching.service";
import { useTestDb } from "../../helpers/db";
import { createComment, createRecipe, createUser } from "../../helpers/factories";

useTestDb();

const asRequester = (user: { _id: Types.ObjectId; isAdmin?: boolean }) => ({
    _id: user._id.toString(),
    isAdmin: user.isAdmin ?? false,
});

describe("findMatches", () => {
    it("returns nothing when the cook has nothing", async () => {
        await createRecipe();

        expect(await findMatches(undefined, undefined)).toEqual([]);
        expect(await findMatches(" , ", undefined)).toEqual([]);
    });

    it("finds recipes that use at least one of the ingredients, and says what's had and missing", async () => {
        await createRecipe({ name: "Rice dish", ingredients: ["2 cups basmati rice", "1 onion", "1 carrot"] });
        await createRecipe({ name: "Salad", ingredients: ["1 cucumber"] });

        const [match, ...rest] = await findMatches("rice,onion", undefined);

        expect(rest).toEqual([]);
        expect(match).toMatchObject({
            name: "Rice dish",
            have: ["basmati rice", "onion"],
            missing: ["carrot"],
            haveCount: 2,
            missingCount: 1,
            locked: false,
        });
    });

    it("accepts the ingredients as a list too (?have=rice&have=onion)", async () => {
        await createRecipe({ ingredients: ["1 cup rice", "1 onion"] });

        const [match] = await findMatches(["rice", "onion"], undefined);

        expect(match.haveCount).toBe(2);
    });

    it("puts the recipes missing the fewest ingredients first, then those using the most of yours", async () => {
        await createRecipe({ name: "Misses 2", ingredients: ["1 egg", "1 leek", "1 fennel"] });
        await createRecipe({ name: "Misses 0", ingredients: ["1 egg"] });
        await createRecipe({ name: "Misses 1, uses 1", ingredients: ["1 egg", "1 leek"] });
        await createRecipe({ name: "Misses 1, uses 2", ingredients: ["1 egg", "1 tomato", "1 leek"] });

        const result = await findMatches("egg,tomato", undefined);

        expect(result.map((r) => r.name)).toEqual([
            "Misses 0",
            "Misses 1, uses 2",
            "Misses 1, uses 1",
            "Misses 2",
        ]);
    });

    it("ignores staples: salt and oil are neither 'had' nor 'missing'", async () => {
        await createRecipe({ ingredients: ["2 eggs", "salt to taste", "2 tbsp olive oil"] });

        const [match] = await findMatches("egg", undefined);

        expect(match).toMatchObject({ have: ["eggs"], missing: [] });
    });

    it("doesn't count a recipe that only shares a staple", async () => {
        await createRecipe({ ingredients: ["1 tsp salt", "1 leek"] });

        expect(await findMatches("salt", undefined)).toEqual([]);
    });

    it("gives the average rating, or null without ratings", async () => {
        const rated = await createRecipe({ name: "Rated", ingredients: ["1 egg"] });
        await createRecipe({ name: "Unrated", ingredients: ["1 egg"] });
        await createComment({ recipe: rated, rating: 5 });
        await createComment({ recipe: rated, rating: 4 });

        const result = await findMatches("egg", undefined);
        const byName = Object.fromEntries(result.map((r) => [r.name, r.rating]));

        expect(byName).toEqual({ Rated: 4.5, Unrated: null });
    });

    it("locks premium recipes for someone who can't open them: counts, but no ingredient names", async () => {
        await createRecipe({ premium: true, ingredients: ["1 egg", "1 leek"] });

        const [match] = await findMatches("egg", undefined);

        expect(match).toMatchObject({ locked: true, haveCount: 1, missingCount: 1, have: [], missing: [] });
    });

    it("opens premium recipes for an admin", async () => {
        const admin = await createUser({ isAdmin: true });
        await createRecipe({ premium: true, ingredients: ["1 egg", "1 leek"] });

        const [match] = await findMatches("egg", asRequester(admin));

        expect(match).toMatchObject({ locked: false, have: ["egg"], missing: ["leek"] });
    });
});

describe("getIngredientSuggestions", () => {
    // The suggestions are cached for 5 minutes in the module. Each test moves the clock
    // 10 minutes further, so it never sees a list cached by an earlier test.
    let offset = 0;
    beforeEach(() => {
        offset += 10 * 60 * 1000;
        const realNow = Date.now.bind(Date);
        vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
    });

    it("lists each ingredient with how many recipes use it, most used first, without staples", async () => {
        await createRecipe({ ingredients: ["2 cups rice", "1 onion", "salt"] });
        await createRecipe({ ingredients: ["1 cup basmati rice", "1 tomato"] });

        const { ingredients } = (await getIngredientSuggestions()) as { ingredients: { name: string; count: number }[] };

        // "rice" also counts "basmati rice", the same way a search for rice would find it.
        expect(ingredients).toEqual([
            { name: "rice", count: 2 },
            { name: "basmati rice", count: 1 },
            { name: "onion", count: 1 },
            { name: "tomato", count: 1 },
        ]);
    });

    it("suggests pairs that are often cooked together, each ingredient in only one pair", async () => {
        await createRecipe({ ingredients: ["1 egg", "1 tomato"] });
        await createRecipe({ ingredients: ["1 egg", "1 tomato"] });
        await createRecipe({ ingredients: ["1 egg", "1 leek"] });

        const { combos } = (await getIngredientSuggestions()) as { combos: { items: string[]; count: number }[] };

        expect(combos).toEqual([{ items: ["egg", "tomato"], count: 2 }]);
    });

    it("reuses the list for 5 minutes, then rebuilds it", async () => {
        await createRecipe({ ingredients: ["1 egg"] });
        const first = await getIngredientSuggestions();

        await createRecipe({ ingredients: ["1 leek"] });
        const findSpy = vi.spyOn(Recipe, "find");

        offset += 4 * 60 * 1000; // 4 minutes later: still cached
        expect(await getIngredientSuggestions()).toBe(first);
        expect(findSpy).not.toHaveBeenCalled();

        offset += 2 * 60 * 1000; // 6 minutes after the first call: rebuilt
        const rebuilt = (await getIngredientSuggestions()) as { ingredients: { name: string }[] };
        expect(rebuilt.ingredients.map((i) => i.name)).toContain("leek");
    });
});
