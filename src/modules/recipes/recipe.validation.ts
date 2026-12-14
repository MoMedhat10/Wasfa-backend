import { z } from "zod";


/**
 * The admin form posts multipart, where every value is text: "true"/"false" must
 * become booleans (Boolean("false") would be true). JSON booleans pass through.
 */
const premiumFlag = z.preprocess(
    v => v === "true" ? true : v === "false" ? false : v,
    z.boolean()
);

/** Every recipe field, with no defaults (see recipeUpdateSchema). */
const recipeFields = {
    // trim() first: Zod runs these in order, so the lengths are checked on the trimmed text.
    name: z.string()
        .trim()
        .min(2, "Name must be at least 2 characters long")
        .max(20, "Name cannot exceed 20 characters"),

    description: z.string()
        .trim()
        .min(5, "Description must be at least 5 characters long")
        .max(100, "Description cannot exceed 100 characters"),

    // Comma-separated in the form; recipe.service splits them.
    ingredients: z.string()
        .min(1, "Ingredients must contain at least one ingredient"),

    instructions: z.string()
        .min(1, "Instructions must contain at least one instruction"),

    premium: premiumFlag,

    cookTime: z.coerce.number()
        .min(1, "Cook time must be at least 1 minute"),

    servings: z.coerce.number()
        .min(1, "Servings must be at least 1")
        .max(20, "Servings cannot exceed 20"),

    level: z.enum(["Easy", "Intermediate", "Hard"]),
};


export const recipeCreateSchema = z.object({
    ...recipeFields,
    premium: recipeFields.premium.default(false),
    level: recipeFields.level.default("Easy"),
});


/**
 * Any subset of the fields. Built without defaults on purpose: under .partial() Zod
 * would still fill them in, and an update that leaves out level or premium would reset them.
 */
export const recipeUpdateSchema = z.object(recipeFields).partial();


export type RecipeCreateInput = z.infer<typeof recipeCreateSchema>;
export type RecipeUpdateInput = z.infer<typeof recipeUpdateSchema>;
