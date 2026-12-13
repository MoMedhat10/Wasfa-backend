import { z } from "zod";


export const recipeSchema = z.object({
    name: z.string()
        .min(2, "Username must be at least 2 characters long")
        .max(20, "Username cannot exceed 20 characters")
        .trim(),

    description: z.string()
        .min(5, "Description must be at least 5 characters long")
        .max(100, "Description cannot exceed 100 characters")
        .trim(),

    ingredients: z.string()
        .min(1, "Ingredients must contain at least one ingredient"),


    instructions: z.string()
        .min(1, "Instructions must contain at least one instruction"),

    premium: z.boolean()
        .default(false),

    //!
    cookTime: z.number()
        .min(1, "Cook time must be at least 1 minute"),

    servings: z.number()
        .min(1, "Servings must be at least 1")
        .max(20, "Servings cannot exceed 20"),

    level: z.enum(["Easy", "Intermediate", "Hard"])
        .default("Easy"),


});


export const recipeUpdateSchema = recipeSchema.partial();
