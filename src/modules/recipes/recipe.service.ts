import fs from "fs";
import Recipe from "./recipe.model";
import Comment from "@modules/comments/comment.model";
import User from "@modules/users/user.model";
import { logActivity } from "@modules/activity/activity.service";
import { canOpenPremium, getUserPlan } from "@modules/billing/plans";
import { cloudinaryRemoveImage, cloudinaryUploadImage } from "@shared/integrations/cloudinary";
import { HttpError } from "@shared/errors/HttpError";
import { AuthUser } from "@shared/types/auth";
import { assertValid } from "@shared/utils/validation";
import { recipeSchema, recipeUpdateSchema } from "./recipe.validation";
import { RecipeData, RecipeFilter } from "./recipe.types";


const MAX_BASIC_RECIPES = 10;
const MAX_PRO_RECIPES = 20;

/** Ingredients a locked premium recipe still shows. */
const PREVIEW_INGREDIENTS = 3;


/** A list field sent either as an array or as one comma-separated string. */
const toList = (value: string[] | string | undefined): string[] | undefined => {
    if (Array.isArray(value)) return value as string[];
    if (typeof value === "string") return value.split(",");
    return undefined;
};

/** Remove an upload's temporary file once it has gone to Cloudinary (or been rejected). */
const removeTempFile = (filePath: string | undefined) => {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
};



/** Create a recipe from the admin form; `imagePath` is the uploaded image's temporary file. */
export const createRecipe = async (data: RecipeData, imagePath: string | undefined, adminId: string | undefined) => {
    // Multipart forms send everything as text.
    const body = { ...data, cookTime: +data.cookTime, servings: +data.servings, premium: Boolean(data.premium) };
    const { name, description, level, cookTime, servings, premium } = body;
    const ingredientsArray = toList(body.ingredients) ?? [];
    const instructionsArray = toList(body.instructions) ?? [];

    // image validation 
    if (!imagePath) {
        throw new HttpError(400, "No image provided.");
    }

    let recipe;
    try {
        assertValid(recipeSchema, body);

        const image = await cloudinaryUploadImage(imagePath);

        recipe = await Recipe.create({
            name,
            description,
            ingredients: ingredientsArray,
            instructions: instructionsArray,
            cookTime,
            servings,
            premium,
            level: level,
            image: {
                url: image.secure_url,
                public_id: image.public_id
            }
        })
    } finally {
        removeTempFile(imagePath);
    }

    await logActivity({
        user: adminId,
        action: "CREATED_RECIPE",
        targetId: recipe._id,
        targetModel: "Recipe",
        details: {
            name: recipe.name,
            message: `Admin created a new recipe: ${recipe.name}`
        }
    });

    return recipe;
};



/** One page of recipes, searched, filtered and sorted. */
export const listRecipes = async (filter: RecipeFilter) => {
    let { sort = "asc", sortBy = "name", filter: duration = "all", page = 1, limit = 6, ingredients, search, type } = filter;

    const sanitizedIngredients = (toList(ingredients) ?? []).map(i => i.trim()).filter(i => i.length > 0);


    const skip = (Number(page) - 1) * Number(limit);
    const query: any = {};
    const sortQuery: any = {};

    if (search && typeof search === "string" && search.trim() !== "" && search.trim().toLowerCase() !== "undefined" && search.trim().toLowerCase() !== "null") {
        query.name = { $regex: search.trim(), $options: "i" };
    }

    if (type === "premium") {
        query.premium = true;
    }

    if (type === "free") {
        query.premium = false;
    } 

    if (duration === "quick") {
        query.cookTime = { $lte: 30 };
    }

    if (duration === "medium") {
        query.cookTime = { $gt: 30, $lte: 60 };
    }

    if (duration === "long") {
        query.cookTime = { $gt: 60 };
    }

    if (sanitizedIngredients.length > 0) {
        query.ingredients = { $all: sanitizedIngredients };
    }

    sortQuery[sortBy] = sort === "asc" ? 1 : -1;

    const recipes = await Recipe.find(query).sort(sortQuery).skip(skip).limit(Number(limit)).populate("comments", ["-__v"]);
    const total = await Recipe.countDocuments(query);
    const totalPages = Math.ceil(total / Number(limit));


    return {
        recipes,
        total,
        totalPages,
        page,
        limit
    };
};



export const countRecipes = () => Recipe.countDocuments();



/** A recipe with its comments; premium recipes come back as a locked preview unless the caller may open them. */
export const getRecipe = async (id: string, user: AuthUser | undefined) => {
    const recipe = await Recipe.findById(id).populate("comments", ["-__v"]);
    if (!recipe) {
        throw new HttpError(404, "Recipe not found");
    }
    if (recipe.premium && !(await canOpenPremium(user))) {
        // Enough for the upgrade gate to show what is locked, not enough to cook it.
        const { instructions, ingredients, ...rest } = recipe.toJSON();
        return { ...rest, ingredients: ingredients.slice(0, PREVIEW_INGREDIENTS), instructions: [], comments: [], locked: true };
    }
    return recipe;
};



/** Delete a recipe, its image and its comments. */
export const deleteRecipe = async (id: string, adminId: string | undefined) => {
    const recipe = await Recipe.findById(id);
    if (!recipe) {
        throw new HttpError(404, "Recipe not found");
    }

    await cloudinaryRemoveImage(recipe.image.public_id);
    await Recipe.findByIdAndDelete(id);
    await Comment.deleteMany({ recipeId: id });


    await logActivity({
        user: adminId,
        action: "DELETED_RECIPE",
        targetId: recipe._id,
        targetModel: "Recipe",
        details: {
            name: recipe.name,
            message: `Admin deleted the recipe: ${recipe.name}`
        }
    });
};



/** Replace a recipe's image with the uploaded one (temporary file at `imagePath`). */
export const updateRecipeImage = async (id: string, imagePath: string | undefined, adminId: string | undefined) => {
    let recipe, image;
    try {
        recipe = await Recipe.findById(id);
        if (!recipe) {
            throw new HttpError(404, "Recipe not found");
        }

        if (!imagePath) {
            throw new HttpError(400, "No image provided.");
        }

        image = await cloudinaryUploadImage(imagePath);

        await cloudinaryRemoveImage(recipe.image.public_id);
        recipe.image = {
            url: image.secure_url,
            public_id: image.public_id
        }
        await recipe.save();
    } finally {
        removeTempFile(imagePath);
    }

    await logActivity({
        user: adminId,
        action: "UPDATED_RECIPE_IMAGE",
        targetId: recipe._id,
        targetModel: "Recipe",
        details: {
            imageUrl: image.secure_url,
            message: `Admin updated the image for recipe: ${recipe.name}`
        }
    });

    return recipe;
};



/** Change some of a recipe's details. */
export const updateRecipe = async (id: string, data: RecipeData, adminId: string | undefined) => {
    // Multipart forms send everything as text.
    const body = { ...data };
    if (body.cookTime) body.cookTime = +body.cookTime;
    if (body.servings) body.servings = +body.servings;
    if (body.premium !== undefined) body.premium = Boolean(body.premium);

    const { name, description, level, cookTime, servings, premium } = body;

    const recipe = await Recipe.findById(id);
    if (!recipe) {
        throw new HttpError(404, "Recipe not found");
    }

    assertValid(recipeUpdateSchema, body);

    const ingredientsArray = body.ingredients !== undefined ? toList(body.ingredients) : undefined;
    const instructionsArray = body.instructions !== undefined ? toList(body.instructions) : undefined;

    const updatedRecipe = await Recipe.findByIdAndUpdate(id, {
        name,
        description,
        ingredients: ingredientsArray,
        instructions: instructionsArray,
        level: level ? level as any : undefined,
        cookTime,
        servings,
        premium
    }, { new: true });



    await logActivity({
        user: adminId,
        action: "UPDATED_RECIPE",
        targetId: updatedRecipe?._id,
        targetModel: "Recipe",
        details: {
            updates: body,
            message: `Admin updated details for recipe: ${updatedRecipe?.name}`
        }
    });

    return updatedRecipe;
};



/** Add a recipe to the user's favourites, or take it out. Paid plans cap how many they can keep. */
export const toggleFavorite = async (userId: string | undefined, recipeId: string) => {
    let user = await User.findById(userId);
    if (!user) {
        throw new HttpError(404, "User not found");
    }

    const recipe = await Recipe.findById(recipeId);
    if (!recipe) {
        throw new HttpError(404, "Recipe not found");
    }

    const isFavorite = user.favoriteRecipes.find(id => id.toString() === recipeId);
    if (isFavorite) {
        user = await User.findByIdAndUpdate(userId, { $pull: { favoriteRecipes: recipeId } }, { new: true });
    } else {
        const plan = await getUserPlan(userId!);
        if (plan === "BASIC" && user.favoriteRecipes.length >= MAX_BASIC_RECIPES) {
            throw new HttpError(403, "Basic plan users can only favorite 10 recipes");
        }
        if (plan === "PRO" && user.favoriteRecipes.length >= MAX_PRO_RECIPES) {
            throw new HttpError(403, "Pro plan users can only favorite 20 recipes");
        }
        user = await User.findByIdAndUpdate(userId, { $push: { favoriteRecipes: recipeId } }, { new: true });
    }

    return user;
};
