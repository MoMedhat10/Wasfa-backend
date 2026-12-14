/**
 * The recipe form schemas. The admin form posts multipart, so every value arrives as text:
 * these tests send strings the way the browser does.
 */
import { describe, it, expect, test } from "vitest";
import { recipeCreateSchema, recipeUpdateSchema } from "@modules/recipes/recipe.validation";

/** A form that passes: every value a string, as multipart sends it. */
const validForm = () => ({
    name: "Koshari",
    description: "Rice, lentils and pasta",
    ingredients: "1 cup rice,1 cup lentils",
    instructions: "Cook,Serve",
    cookTime: "45",
    servings: "4",
});

/** The first error message for a field, or undefined. */
const messageFor = (result: ReturnType<typeof recipeCreateSchema.safeParse>, field: string) =>
    result.error?.issues.find((i) => i.path[0] === field)?.message;

describe("recipeCreateSchema", () => {
    it("accepts a valid form and turns numbers from text into numbers", () => {
        const result = recipeCreateSchema.parse(validForm());

        expect(result.cookTime).toBe(45);
        expect(result.servings).toBe(4);
    });

    it("defaults premium to false and level to Easy", () => {
        const result = recipeCreateSchema.parse(validForm());

        expect(result.premium).toBe(false);
        expect(result.level).toBe("Easy");
    });

    test.each([
        ["the text 'true'", "true", true],
        ["the text 'false'", "false", false],
        ["a JSON true", true, true],
        ["a JSON false", false, false],
    ])("reads premium from %s", (_what, premium, expected) => {
        expect(recipeCreateSchema.parse({ ...validForm(), premium }).premium).toBe(expected);
    });

    it("rejects any other premium value (Boolean('yes') would be true)", () => {
        expect(recipeCreateSchema.safeParse({ ...validForm(), premium: "yes" }).success).toBe(false);
    });

    it("trims the name and description", () => {
        const result = recipeCreateSchema.parse({ ...validForm(), name: "  Koshari  ", description: "  Rice and lentils  " });

        expect(result.name).toBe("Koshari");
        expect(result.description).toBe("Rice and lentils");
    });

    it("counts the name's length after trimming, so spaces can't pad a 1-letter name", () => {
        // Otherwise "  a  " passes here and then fails Mongoose's minlength: a 500 instead of a 400.
        const result = recipeCreateSchema.safeParse({ ...validForm(), name: "  a  " });

        expect(result.success).toBe(false);
    });

    it("counts the description's length after trimming too", () => {
        const result = recipeCreateSchema.safeParse({ ...validForm(), description: "  ab   " });

        expect(result.success).toBe(false);
    });

    test.each([
        ["too short", "K", "Name must be at least 2 characters long"],
        ["too long", "K".repeat(21), "Name cannot exceed 20 characters"],
    ])("names the recipe's name field when it is %s", (_why, name, message) => {
        expect(messageFor(recipeCreateSchema.safeParse({ ...validForm(), name }), "name")).toBe(message);
    });

    test.each([
        ["cookTime", "0", "Cook time must be at least 1 minute"],
        ["servings", "0", "Servings must be at least 1"],
        ["servings", "21", "Servings cannot exceed 20"],
    ])("rejects %s=%s", (field, value, message) => {
        expect(messageFor(recipeCreateSchema.safeParse({ ...validForm(), [field]: value }), field)).toBe(message);
    });

    it("rejects a cook time that isn't a number", () => {
        expect(recipeCreateSchema.safeParse({ ...validForm(), cookTime: "soon" }).success).toBe(false);
    });

    it("rejects an unknown level", () => {
        expect(recipeCreateSchema.safeParse({ ...validForm(), level: "Expert" }).success).toBe(false);
    });

    test.each([["name"], ["description"], ["ingredients"], ["instructions"], ["cookTime"], ["servings"]])(
        "requires %s",
        (field) => {
            const form: Record<string, unknown> = validForm();
            delete form[field];

            expect(recipeCreateSchema.safeParse(form).success).toBe(false);
        },
    );

    it("rejects empty ingredients", () => {
        expect(recipeCreateSchema.safeParse({ ...validForm(), ingredients: "" }).success).toBe(false);
    });
});

describe("recipeUpdateSchema", () => {
    it("accepts an empty update", () => {
        expect(recipeUpdateSchema.parse({})).toEqual({});
    });

    it("doesn't fill in defaults, so leaving out level or premium keeps their current values", () => {
        const result = recipeUpdateSchema.parse({ name: "New name" });

        expect(result).toEqual({ name: "New name" });
        expect(result).not.toHaveProperty("premium");
        expect(result).not.toHaveProperty("level");
    });

    it("still checks the fields that are sent", () => {
        expect(recipeUpdateSchema.safeParse({ servings: "50" }).success).toBe(false);
        expect(recipeUpdateSchema.safeParse({ name: "  a " }).success).toBe(false);
    });

    it("reads premium from text, like the create form", () => {
        expect(recipeUpdateSchema.parse({ premium: "true" }).premium).toBe(true);
    });
});
