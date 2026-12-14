import fs from "fs";
import Recipe from "./recipe.model";
import Comment from "@modules/comments/comment.model";
import User from "@modules/users/user.model";
import { logActivity } from "@modules/activity/activity.service";
import { canOpenPremium, getUserPlan } from "@modules/billing/plans";
import { cloudinaryRemoveImage, cloudinaryUploadImage } from "@shared/integrations/cloudinary";
import { HttpError } from "@shared/errors/HttpError";
import { AuthUser } from "@shared/types/auth";
import { RecipeCreateInput, RecipeUpdateInput } from "./recipe.validation";
import { RecipeFilter } from "./recipe.types";
import { containsText, pagination } from "@shared/utils/query";


const MAX_BASIC_RECIPES = 10;
const MAX_PRO_RECIPES = 20;

/** Ingredients a locked premium recipe still shows. */
const PREVIEW_INGREDIENTS = 3;

/** Average rating a recipe needs for the "Top rated" filter. */
const HIGH_RATING = 4;

/** Fields the recipe list can be sorted by ("rating" is the average of the comments' ratings). */
const SORTABLE = ["name", "rating", "cookTime", "servings", "createdAt"];


/** A list field sent either as an array or as one comma-separated string; each item trimmed, empty ones dropped. */
const toList = (value: unknown): string[] | undefined => {
    const items = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : undefined;
    return items?.map(item => String(item).trim()).filter(item => item.length > 0);
};

/** Remove an upload's temporary file once it has gone to Cloudinary (or been rejected). */
const removeTempFile = (filePath: string | undefined) => {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
};



/**
 * Create a recipe from the admin form (input checked and coerced by recipeCreateSchema
 * on the route); `imagePath` is the uploaded image's temporary file.
 */
export const createRecipe = async (data: RecipeCreateInput, imagePath: string, adminId: string | undefined) => {
    const { name, description, level, cookTime, servings, premium } = data;
    const ingredientsArray = toList(data.ingredients) ?? [];
    const instructionsArray = toList(data.instructions) ?? [];

    let recipe;
    try {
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
    const { sort, sortBy, filter: duration, ingredients, search, type } = filter;
    const { page, limit, skip } = pagination(filter, { defaultLimit: 6, maxLimit: 50 });

    const query: Record<string, unknown> = {};

    // The home page has sent the text "undefined"/"null" for an empty search box.
    const name = typeof search === "string" && !["undefined", "null"].includes(search.trim().toLowerCase())
        ? containsText(search)
        : undefined;
    if (name) {
        query.name = name;
    }

    if (type === "premium") {
        query.premium = true;
    } else if (type === "free") {
        query.premium = false;
    }

    if (duration === "quick") {
        query.cookTime = { $lte: 30 };
    } else if (duration === "medium") {
        query.cookTime = { $gt: 30, $lte: 60 };
    } else if (duration === "long") {
        query.cookTime = { $gt: 60 };
    }

    const ingredientLines = toList(ingredients) ?? [];
    if (ingredientLines.length > 0) {
        query.ingredients = { $all: ingredientLines };
    }

    const sortField = typeof sortBy === "string" && SORTABLE.includes(sortBy) ? sortBy : "name";
    const direction = sort === "desc" ? -1 : 1;
    const needsRating = sortField === "rating" || duration === "high-rated";

    // The rating isn't stored on the recipe: it is the average of its comments' ratings, so the
    // database works it out here. This query only decides which recipes, in what order; the page's
    // recipes are then loaded normally, so the response looks the same whatever the sort.
    const [result] = await Recipe.aggregate<{ ids: { _id: unknown }[]; total: { n: number }[] }>([
        { $match: query },
        ...(needsRating ? [
            {
                $lookup: {
                    from: Comment.collection.name,
                    localField: "_id",
                    foreignField: "recipeId",
                    as: "ratings",
                    pipeline: [{ $project: { rating: 1 } }],
                },
            },
            { $addFields: { rating: { $avg: "$ratings.rating" } } },
            // Unrated recipes go last whichever way the list is sorted.
            { $addFields: { rated: { $cond: [{ $eq: ["$rating", null] }, 0, 1] } } },
        ] : []),
        ...(duration === "high-rated" ? [{ $match: { rating: { $gte: HIGH_RATING } } }] : []),
        {
            $sort: sortField === "rating"
                ? { rated: -1, rating: direction, name: 1, _id: 1 }
                : { [sortField]: direction, _id: 1 },
        },
        {
            $facet: {
                ids: [{ $skip: skip }, { $limit: limit }, { $project: { _id: 1 } }],
                total: [{ $count: "n" }],
            },
        },
    ]);

    const ids = result.ids.map(r => String(r._id));
    const found = await Recipe.find({ _id: { $in: ids } }).populate("comments", ["-__v"]);
    const recipes = ids.map(id => found.find(r => String(r._id) === id)).filter(r => r !== undefined);

    const total = result.total[0]?.n ?? 0;

    return {
        recipes,
        total,
        totalPages: Math.ceil(total / limit),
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
    // Otherwise the deleted recipe keeps taking a place in users' capped favourites.
    await User.updateMany({ favoriteRecipes: recipe._id }, { $pull: { favoriteRecipes: recipe._id } });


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
export const updateRecipeImage = async (id: string, imagePath: string, adminId: string | undefined) => {
    let recipe, image;
    try {
        recipe = await Recipe.findById(id);
        if (!recipe) {
            throw new HttpError(404, "Recipe not found");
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



/** Change some of a recipe's details (input checked by recipeUpdateSchema on the route; absent fields stay as they are). */
export const updateRecipe = async (id: string, data: RecipeUpdateInput, adminId: string | undefined) => {
    const { name, description, level, cookTime, servings, premium } = data;

    const recipe = await Recipe.findById(id);
    if (!recipe) {
        throw new HttpError(404, "Recipe not found");
    }

    const ingredientsArray = data.ingredients !== undefined ? toList(data.ingredients) : undefined;
    const instructionsArray = data.instructions !== undefined ? toList(data.instructions) : undefined;

    const updatedRecipe = await Recipe.findByIdAndUpdate(id, {
        name,
        description,
        ingredients: ingredientsArray,
        instructions: instructionsArray,
        level,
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
            updates: data,
            message: `Admin updated details for recipe: ${updatedRecipe?.name}`
        }
    });

    return updatedRecipe;
};



/**
 * Add a recipe to the user's favourites, or take it out. Saving is for paid plans, which cap how
 * many they keep; anyone can take a favourite out.
 */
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
        if (plan === "FREE") {
            throw new HttpError(403, "Upgrade to a paid plan to save favourite recipes");
        }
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
