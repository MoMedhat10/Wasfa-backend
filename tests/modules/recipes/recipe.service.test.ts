/**
 * The recipe service, against a real (in-memory) database. Cloudinary is faked (helpers/mocks).
 */
import "../../helpers/mocks";
import { describe, it, expect, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { Types } from "mongoose";
import Recipe from "@modules/recipes/recipe.model";
import User from "@modules/users/user.model";
import Comment from "@modules/comments/comment.model";
import Activity from "@modules/activity/activity.model";
import * as recipes from "@modules/recipes/recipe.service";
import { cloudinaryRemoveImage, cloudinaryUploadImage } from "@shared/integrations/cloudinary";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createComment, createRecipe, createSubscription, createUser } from "../../helpers/factories";

useTestDb();

async function errorFrom(fn: () => Promise<unknown>): Promise<HttpError> {
    try {
        await fn();
    } catch (error) {
        if (error instanceof HttpError) return error;
        throw error;
    }
    throw new Error("expected an HttpError to be thrown");
}

/** A real temporary file standing in for multer's upload, so tests can check it gets removed. */
function tempImage() {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wasfa-test-")), "upload.png");
    fs.writeFileSync(file, "not really a png");
    return file;
}

const asRequester = (user: { _id: Types.ObjectId; isAdmin?: boolean }) => ({
    _id: user._id.toString(),
    isAdmin: user.isAdmin ?? false,
});

const unknownId = () => new Types.ObjectId().toString();

/** The fields the admin form sends after recipeCreateSchema has parsed them. */
const formData = (overrides = {}) => ({
    name: "Koshari",
    description: "Rice, lentils and pasta",
    ingredients: "1 cup rice,1 cup lentils",
    instructions: "Cook the rice,Serve",
    cookTime: 45,
    servings: 4,
    premium: false,
    level: "Easy" as const,
    ...overrides,
});

// ---------------------------------------------------------------------------

describe("createRecipe", () => {
    it("uploads the image and stores the recipe with its URL", async () => {
        const admin = await createUser({ isAdmin: true });
        const file = tempImage();

        const recipe = await recipes.createRecipe(formData(), file, admin._id.toString());

        expect(cloudinaryUploadImage).toHaveBeenCalledWith(file);
        expect(recipe.image).toMatchObject({ url: "https://res.cloudinary.test/upload.png", public_id: "test/upload.png" });
        expect(await Recipe.countDocuments()).toBe(1);
    });

    it("splits the comma-separated lists and trims each line", async () => {
        const admin = await createUser({ isAdmin: true });

        const recipe = await recipes.createRecipe(
            formData({ ingredients: "1 cup rice, 1 onion ,", instructions: "Cook ,  Serve" }),
            tempImage(),
            admin._id.toString(),
        );

        expect(recipe.ingredients).toEqual(["1 cup rice", "1 onion"]);
        expect(recipe.instructions).toEqual(["Cook", "Serve"]);
    });

    it("removes the temporary upload file", async () => {
        const admin = await createUser({ isAdmin: true });
        const file = tempImage();

        await recipes.createRecipe(formData(), file, admin._id.toString());

        expect(fs.existsSync(file)).toBe(false);
    });

    it("removes the temporary file even when the upload fails", async () => {
        const admin = await createUser({ isAdmin: true });
        const file = tempImage();
        vi.mocked(cloudinaryUploadImage).mockRejectedValueOnce(new Error("Cloudinary down"));

        await expect(recipes.createRecipe(formData(), file, admin._id.toString())).rejects.toThrow("Cloudinary down");

        expect(fs.existsSync(file)).toBe(false);
        expect(await Recipe.countDocuments()).toBe(0);
    });

    it("logs the activity against the admin", async () => {
        const admin = await createUser({ isAdmin: true });

        const recipe = await recipes.createRecipe(formData(), tempImage(), admin._id.toString());

        const activity = await Activity.findOne({ action: "CREATED_RECIPE" });
        expect(activity?.user.toString()).toBe(admin._id.toString());
        expect(activity?.targetId?.toString()).toBe(recipe._id.toString());
    });
});

// ---------------------------------------------------------------------------

describe("listRecipes", () => {
    const names = (result: { recipes: { name: string }[] }) => result.recipes.map((r) => r.name);

    it("sorts by name by default, 6 per page", async () => {
        for (const name of ["Fattah", "Bamya", "Koshari", "Molokhia", "Ful", "Taameya", "Mahshi"]) {
            await createRecipe({ name });
        }

        const result = await recipes.listRecipes({});

        expect(names(result)).toEqual(["Bamya", "Fattah", "Ful", "Koshari", "Mahshi", "Molokhia"]);
        expect(result).toMatchObject({ page: 1, limit: 6, total: 7, totalPages: 2 });
    });

    it("returns page and limit as numbers, even though the query string has text", async () => {
        const result = await recipes.listRecipes({ page: "2", limit: "3" });

        expect(result.page).toBe(2);
        expect(result.limit).toBe(3);
    });

    it("pages through the results", async () => {
        for (const name of ["A1", "A2", "A3", "A4", "A5"]) await createRecipe({ name });

        const result = await recipes.listRecipes({ page: "2", limit: "2" });

        expect(names(result)).toEqual(["A3", "A4"]);
    });

    it.each([
        ["cookTime", "asc", ["Quick", "Medium", "Slow"]],
        ["cookTime", "desc", ["Slow", "Medium", "Quick"]],
        ["servings", "desc", ["Medium", "Quick", "Slow"]],
    ])("sorts by %s %s", async (sortBy, sort, expected) => {
        await createRecipe({ name: "Slow", cookTime: 120, servings: 1 });
        await createRecipe({ name: "Quick", cookTime: 10, servings: 4 });
        await createRecipe({ name: "Medium", cookTime: 45, servings: 8 });

        expect(names(await recipes.listRecipes({ sortBy, sort }))).toEqual(expected);
    });

    it("sorts by average rating, highest first, with unrated recipes last", async () => {
        // Neither the creation order nor the alphabetical order is the rating order,
        // so only a real rating sort passes.
        await createRecipe({ name: "Bamya" }); // unrated
        const okay = await createRecipe({ name: "Molokhia" });
        const great = await createRecipe({ name: "Zaatar" });
        await createComment({ recipe: okay, rating: 3 });
        await createComment({ recipe: great, rating: 5 });
        await createComment({ recipe: great, rating: 4 });

        const result = await recipes.listRecipes({ sortBy: "rating", sort: "desc" });

        expect(names(result)).toEqual(["Zaatar", "Molokhia", "Bamya"]);
    });

    it("keeps unrated recipes last when sorting by rating ascending too", async () => {
        const great = await createRecipe({ name: "Great" });
        const okay = await createRecipe({ name: "Okay" });
        await createRecipe({ name: "Unrated" });
        await createComment({ recipe: okay, rating: 2 });
        await createComment({ recipe: great, rating: 5 });

        const result = await recipes.listRecipes({ sortBy: "rating", sort: "asc" });

        expect(names(result)).toEqual(["Okay", "Great", "Unrated"]);
    });

    it("filter=high-rated keeps recipes averaging 4 stars or more", async () => {
        const four = await createRecipe({ name: "Four" });
        const almost = await createRecipe({ name: "Almost" });
        await createRecipe({ name: "Unrated" });
        await createComment({ recipe: four, rating: 5 });
        await createComment({ recipe: four, rating: 3 }); // average 4: in
        await createComment({ recipe: almost, rating: 4 });
        await createComment({ recipe: almost, rating: 3 }); // average 3.5: out

        const result = await recipes.listRecipes({ filter: "high-rated" });

        expect(names(result)).toEqual(["Four"]);
        expect(result.total).toBe(1);
    });

    it("falls back to sorting by name for a field it doesn't sort by", async () => {
        await createRecipe({ name: "Bamya" });
        await createRecipe({ name: "Arz" });

        expect(names(await recipes.listRecipes({ sortBy: "image.public_id" }))).toEqual(["Arz", "Bamya"]);
    });

    it("includes each recipe's comments, so the cards can show their rating", async () => {
        const recipe = await createRecipe();
        await createComment({ recipe, rating: 4 });

        const result = await recipes.listRecipes({});
        const json = JSON.parse(JSON.stringify(result.recipes));

        expect(json[0].id).toBe(recipe._id.toString());
        expect(json[0].comments).toHaveLength(1);
        expect(json[0].comments[0].rating).toBe(4);
    });

    it("searches names, ignoring case", async () => {
        await createRecipe({ name: "Chicken Fattah" });
        await createRecipe({ name: "Fattah" });
        await createRecipe({ name: "Koshari" });

        expect(names(await recipes.listRecipes({ search: "FATTAH" }))).toEqual(["Chicken Fattah", "Fattah"]);
    });

    it("matches regex characters in the search literally", async () => {
        await createRecipe({ name: "Rice (white)" });
        await createRecipe({ name: "Rice white" });

        expect(names(await recipes.listRecipes({ search: "(white)" }))).toEqual(["Rice (white)"]);
    });

    it.each([["undefined"], ["null"], ["   "]])("treats search=%s as no search", async (search) => {
        await createRecipe();

        expect((await recipes.listRecipes({ search })).total).toBe(1);
    });

    it.each([
        ["premium", ["Paid"]],
        ["free", ["Free"]],
        ["all", ["Free", "Paid"]],
    ])("filters by type=%s", async (type, expected) => {
        await createRecipe({ name: "Paid", premium: true });
        await createRecipe({ name: "Free", premium: false });

        expect(names(await recipes.listRecipes({ type }))).toEqual(expected);
    });

    it.each([
        ["quick", ["T10", "T30"]],
        ["medium", ["T31", "T60"]],
        ["long", ["T61"]],
        ["all", ["T10", "T30", "T31", "T60", "T61"]],
    ])("filter=%s uses the 30 and 60 minute boundaries", async (filter, expected) => {
        for (const cookTime of [10, 30, 31, 60, 61]) await createRecipe({ name: `T${cookTime}`, cookTime });

        expect(names(await recipes.listRecipes({ filter }))).toEqual(expected);
    });

    it("keeps recipes that have every listed ingredient line", async () => {
        await createRecipe({ name: "Both", ingredients: ["2 cups rice", "1 onion"] });
        await createRecipe({ name: "Rice only", ingredients: ["2 cups rice"] });

        expect(names(await recipes.listRecipes({ ingredients: "2 cups rice,1 onion" }))).toEqual(["Both"]);
        // What the home page sends: an empty list means no filter.
        expect((await recipes.listRecipes({ ingredients: "" })).total).toBe(2);
    });

    it.each([
        ["page=-1", { page: "-1" }, { page: 1 }],
        ["page=abc", { page: "abc" }, { page: 1 }],
        ["limit=0", { limit: "0" }, { limit: 6 }],
        ["limit=1000", { limit: "1000" }, { limit: 50 }],
    ])("turns %s into a safe value", async (_label, query, expected) => {
        await createRecipe();

        const result = await recipes.listRecipes(query);

        expect(result).toMatchObject(expected);
        expect(Number.isFinite(result.totalPages)).toBe(true);
    });
});

// ---------------------------------------------------------------------------

describe("getRecipe", () => {
    const premiumRecipe = () =>
        createRecipe({
            premium: true,
            ingredients: ["1 a", "2 b", "3 c", "4 d", "5 e"],
            instructions: ["Secret step"],
        });

    it("returns a free recipe in full to anyone, with its comments", async () => {
        const recipe = await createRecipe();
        await createComment({ recipe });

        const result = await recipes.getRecipe(recipe._id.toString(), undefined);
        const json = JSON.parse(JSON.stringify(result));

        expect(json.instructions).toEqual(recipe.instructions);
        expect(json.comments).toHaveLength(1);
        expect(json).not.toHaveProperty("locked");
    });

    it("locks a premium recipe for an anonymous visitor: 3 ingredients, no steps, no comments", async () => {
        const recipe = await premiumRecipe();
        await createComment({ recipe });

        const result: any = await recipes.getRecipe(recipe._id.toString(), undefined);

        expect(result.locked).toBe(true);
        expect(result.ingredients).toEqual(["1 a", "2 b", "3 c"]);
        expect(result.instructions).toEqual([]);
        expect(result.comments).toEqual([]);
        expect(result.name).toBe(recipe.name);
    });

    it("locks a premium recipe for a FREE user", async () => {
        const user = await createUser();
        const recipe = await premiumRecipe();

        const result: any = await recipes.getRecipe(recipe._id.toString(), asRequester(user));

        expect(result.locked).toBe(true);
    });

    it("locks it for a user whose subscription was cancelled", async () => {
        const user = await createUser();
        await createSubscription({ user, status: "canceled" });
        const recipe = await premiumRecipe();

        const result: any = await recipes.getRecipe(recipe._id.toString(), asRequester(user));

        expect(result.locked).toBe(true);
    });

    it("opens it for an active subscriber", async () => {
        const user = await createUser({ plan: "BASIC" });
        const recipe = await premiumRecipe();

        const result = JSON.parse(JSON.stringify(await recipes.getRecipe(recipe._id.toString(), asRequester(user))));

        expect(result.locked).toBeUndefined();
        expect(result.instructions).toEqual(["Secret step"]);
        expect(result.ingredients).toHaveLength(5);
    });

    it("opens it for an admin", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await premiumRecipe();

        const result = JSON.parse(JSON.stringify(await recipes.getRecipe(recipe._id.toString(), asRequester(admin))));

        expect(result.instructions).toEqual(["Secret step"]);
    });

    it("gives 404 for a recipe that doesn't exist", async () => {
        expect((await errorFrom(() => recipes.getRecipe(unknownId(), undefined))).status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("updateRecipe", () => {
    it("changes only the fields sent", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe({ name: "Old", premium: true, level: "Hard", cookTime: 90 });

        const updated = await recipes.updateRecipe(recipe._id.toString(), { name: "New" }, admin._id.toString());

        expect(updated).toMatchObject({ name: "New", premium: true, level: "Hard", cookTime: 90 });
        expect(updated?.ingredients).toEqual(recipe.ingredients);
    });

    it("splits and trims new ingredient and instruction lists", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();

        const updated = await recipes.updateRecipe(
            recipe._id.toString(),
            { ingredients: "1 egg, 2 tomatoes", instructions: "Fry" },
            admin._id.toString(),
        );

        expect(updated?.ingredients).toEqual(["1 egg", "2 tomatoes"]);
        expect(updated?.instructions).toEqual(["Fry"]);
    });

    it("logs the activity against the admin", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();

        await recipes.updateRecipe(recipe._id.toString(), { servings: 3 }, admin._id.toString());

        const activity = await Activity.findOne({ action: "UPDATED_RECIPE" });
        expect(activity?.user.toString()).toBe(admin._id.toString());
        expect(activity?.targetId?.toString()).toBe(recipe._id.toString());
    });

    it("gives 404 for a recipe that doesn't exist", async () => {
        const error = await errorFrom(() => recipes.updateRecipe(unknownId(), { name: "New" }, undefined));

        expect(error.status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("updateRecipeImage", () => {
    it("uploads the new image, removes the old one, and saves the new URL", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();
        const oldPublicId = recipe.image.public_id;
        const file = tempImage();

        const updated = await recipes.updateRecipeImage(recipe._id.toString(), file, admin._id.toString());

        expect(cloudinaryUploadImage).toHaveBeenCalledWith(file);
        expect(cloudinaryRemoveImage).toHaveBeenCalledWith(oldPublicId);
        expect((await Recipe.findById(recipe._id))?.image.public_id).toBe("test/upload.png");
        expect(updated.image.public_id).toBe("test/upload.png");
        expect(fs.existsSync(file)).toBe(false);
    });

    it("keeps the old image when the upload fails", async () => {
        const recipe = await createRecipe();
        vi.mocked(cloudinaryUploadImage).mockRejectedValueOnce(new Error("Cloudinary down"));

        await expect(recipes.updateRecipeImage(recipe._id.toString(), tempImage(), undefined)).rejects.toThrow();

        expect(cloudinaryRemoveImage).not.toHaveBeenCalled();
        expect((await Recipe.findById(recipe._id))?.image.public_id).toBe(recipe.image.public_id);
    });

    it("gives 404 for an unknown recipe, without uploading, and still removes the temp file", async () => {
        const file = tempImage();

        const error = await errorFrom(() => recipes.updateRecipeImage(unknownId(), file, undefined));

        expect(error.status).toBe(404);
        expect(cloudinaryUploadImage).not.toHaveBeenCalled();
        expect(fs.existsSync(file)).toBe(false);
    });
});

// ---------------------------------------------------------------------------

describe("deleteRecipe", () => {
    it("deletes the recipe and its image", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();

        await recipes.deleteRecipe(recipe._id.toString(), admin._id.toString());

        expect(await Recipe.findById(recipe._id)).toBeNull();
        expect(cloudinaryRemoveImage).toHaveBeenCalledWith(recipe.image.public_id);
    });

    it("deletes the recipe's comments, and only those", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();
        const other = await createRecipe();
        await createComment({ recipe });
        await createComment({ recipe: other });

        await recipes.deleteRecipe(recipe._id.toString(), admin._id.toString());

        expect(await Comment.countDocuments({ recipeId: recipe._id })).toBe(0);
        expect(await Comment.countDocuments({ recipeId: other._id })).toBe(1);
    });

    it("takes the recipe out of everyone's favourites, so it stops counting toward their cap", async () => {
        const recipe = await createRecipe();
        const kept = await createRecipe();
        const user = await createUser();
        await User.findByIdAndUpdate(user._id, { favoriteRecipes: [recipe._id, kept._id] });

        await recipes.deleteRecipe(recipe._id.toString(), user._id.toString());

        const favorites = (await User.findById(user._id))!.favoriteRecipes.map(String);
        expect(favorites).toEqual([kept._id.toString()]);
    });

    it("logs the activity against the admin", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe({ name: "Gone" });

        await recipes.deleteRecipe(recipe._id.toString(), admin._id.toString());

        const activity = await Activity.findOne({ action: "DELETED_RECIPE" });
        expect(activity?.user.toString()).toBe(admin._id.toString());
        expect(activity?.details?.name).toBe("Gone");
    });

    it("gives 404 for a recipe that doesn't exist", async () => {
        expect((await errorFrom(() => recipes.deleteRecipe(unknownId(), undefined))).status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("toggleFavorite", () => {
    /** A user who already has `count` favourites. */
    async function userWithFavorites(plan: "BASIC" | "PRO", count: number) {
        const user = await createUser({ plan });
        const saved = await Promise.all(Array.from({ length: count }, () => createRecipe()));
        await User.findByIdAndUpdate(user._id, { favoriteRecipes: saved.map((r) => r._id) });
        return user;
    }

    it("adds a recipe to a subscriber's favourites, then takes it out", async () => {
        const user = await createUser({ plan: "BASIC" });
        const recipe = await createRecipe();

        const added = await recipes.toggleFavorite(user._id.toString(), recipe._id.toString());
        expect(added?.favoriteRecipes.map(String)).toEqual([recipe._id.toString()]);

        const removed = await recipes.toggleFavorite(user._id.toString(), recipe._id.toString());
        expect(removed?.favoriteRecipes).toHaveLength(0);
    });

    it("never returns the password hash", async () => {
        const user = await createUser({ plan: "BASIC" });
        const recipe = await createRecipe();

        const added = await recipes.toggleFavorite(user._id.toString(), recipe._id.toString());
        const removed = await recipes.toggleFavorite(user._id.toString(), recipe._id.toString());

        expect(JSON.parse(JSON.stringify(added))).not.toHaveProperty("password");
        expect(JSON.parse(JSON.stringify(removed))).not.toHaveProperty("password");
    });

    it("refuses a FREE user with 403: favourites are a paid feature", async () => {
        const user = await createUser();
        const recipe = await createRecipe();

        const error = await errorFrom(() => recipes.toggleFavorite(user._id.toString(), recipe._id.toString()));

        expect(error.status).toBe(403);
        expect((await User.findById(user._id))!.favoriteRecipes).toHaveLength(0);
    });

    it("still lets a user whose plan ended remove a favourite they saved", async () => {
        const user = await createUser();
        const recipe = await createRecipe();
        await User.findByIdAndUpdate(user._id, { favoriteRecipes: [recipe._id] });

        const result = await recipes.toggleFavorite(user._id.toString(), recipe._id.toString());

        expect(result?.favoriteRecipes).toHaveLength(0);
    });

    it.each([
        ["BASIC", 10, "Basic plan users can only favorite 10 recipes"],
        ["PRO", 20, "Pro plan users can only favorite 20 recipes"],
    ] as const)("stops a %s user at %i favourites", async (plan, cap, message) => {
        const user = await userWithFavorites(plan, cap);
        const recipe = await createRecipe();

        const error = await errorFrom(() => recipes.toggleFavorite(user._id.toString(), recipe._id.toString()));

        expect(error.status).toBe(403);
        expect(error.message).toBe(message);
    });

    it.each([
        ["BASIC", 9],
        ["PRO", 19],
    ] as const)("lets a %s user with %i favourites add one more", async (plan, count) => {
        const user = await userWithFavorites(plan, count);
        const recipe = await createRecipe();

        const result = await recipes.toggleFavorite(user._id.toString(), recipe._id.toString());

        expect(result?.favoriteRecipes).toHaveLength(count + 1);
    });

    it("gives 404 for an unknown recipe", async () => {
        const user = await createUser({ plan: "BASIC" });

        const error = await errorFrom(() => recipes.toggleFavorite(user._id.toString(), unknownId()));

        expect(error.status).toBe(404);
    });

    it("gives 404 for an unknown user", async () => {
        const recipe = await createRecipe();

        const error = await errorFrom(() => recipes.toggleFavorite(unknownId(), recipe._id.toString()));

        expect(error.status).toBe(404);
    });
});
