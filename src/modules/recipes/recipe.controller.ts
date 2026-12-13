import { Request, Response } from "express"
import asyncHandler from "express-async-handler";
import Recipe, { validateOptionalRecipe, validateRecipe } from "./recipe.model";
import fs from "fs";
import path from "path";
import { cloudinaryRemoveImage, cloudinaryUploadImage } from "@shared/integrations/cloudinary";
import Comment from "@modules/comments/comment.model";
import { sortByType, sortType, filterType } from "@shared/types/query";
import User from "@modules/users/user.model"
import Activity from "@modules/activity/activity.model";
import { getUserPlan } from "@modules/billing/plans";
import { ingredientName, isStaple, sanitizeTerms, termPattern } from "./ingredients";


const MAX_BASIC_RECIPES = 10;
const MAX_PRO_RECIPES = 20;

interface RecipeFilter {
    sortBy?: sortByType;
    sort?: sortType;
    filter?: filterType;
    page?: number;
    limit?: number;
    ingredients?: string | string[];
    search?: string;
    type?: string;
}


interface RecipeData {
    name: string;
    description: string;
    ingredients: string[] | string;
    instructions: string[] | string;
    level: string;
    cookTime: number;
    servings: number;
    premium: boolean;
}


const imgDir = path.join(__dirname, "../../images");



/**
 * @desc    create new Recipe
 * @route   /api/recipes
 * @method  POST
 * @access  private (admin only)
 */
export const createRecipe = asyncHandler(async (req: Request<{}, {}, RecipeData>, res: Response) => {

    req.body.cookTime = +req.body.cookTime;
    req.body.servings = +req.body.servings;
    req.body.premium = Boolean(req.body.premium);
    const { name, description, ingredients, instructions, level, cookTime, servings, premium } = req.body;

    let ingredientsArray: string[] = [];
    if (Array.isArray(ingredients)) {
        ingredientsArray = ingredients as string[];
    } else if (typeof ingredients === "string") {
        ingredientsArray = ingredients.split(",");
    }

    let instructionsArray: string[] = [];
    if (Array.isArray(instructions)) {
        instructionsArray = instructions as string[];
    } else if (typeof instructions === "string") {
        instructionsArray = instructions.split(",");
    }


    // image validation 
    if (!req.file) {
        res.status(400).json({ message: "No image provided." })
        return
    }

    //validation
    const result = validateRecipe(req.body);
    if (!result.success) {
        // delete image if validation fails
        fs.unlinkSync(path.join(imgDir, req.file.filename));
        const formattedErrors = result.error.issues.map(issue => ({
            field: issue.path.join('.'),
            message: issue.message
        }));

        res.status(400).json({
            message: "Validation failed",
            errors: formattedErrors
        });
        return;
    }

    const imagePath = path.join(imgDir, req.file.filename);

    try {
        const image = await cloudinaryUploadImage(imagePath);

        const recipe = await Recipe.create({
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

        fs.unlinkSync(imagePath);

        await Activity.create({
            user: req.user?._id,
            action: "CREATED_RECIPE",
            targetId: recipe._id,
            targetModel: "Recipe",
            details: {
                name: recipe.name,
                message: `Admin created a new recipe: ${recipe.name}`
            }
        });

        res.status(201).json(recipe);

    } catch (error) {
        fs.unlinkSync(imagePath);
        throw error;
    }
})





/**
 * @desc   get recipes
 * @route   /api/recipes
 * @method  GET
 * @access  public 
 */
export const getRecipes = asyncHandler(async (req: Request<{}, {}, {}, RecipeFilter>, res: Response) => {
    let { sort = "asc", sortBy = "name", filter = "all", page = 1, limit = 6, ingredients, search, type } = req.query;

    let ingredientsArray: string[] = [];
    if (ingredients) {
        if (Array.isArray(ingredients)) {
            ingredientsArray = ingredients as string[];
        } else if (typeof ingredients === "string") {
            ingredientsArray = ingredients.split(",");
        }
    }

    const sanitizedIngredients = ingredientsArray.map(i => i.trim()).filter(i => i.length > 0);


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

    if (filter === "quick") {
        query.cookTime = { $lte: 30 };
    }

    if (filter === "medium") {
        query.cookTime = { $gt: 30, $lte: 60 };
    }

    if (filter === "long") {
        query.cookTime = { $gt: 60 };
    }

    if (sanitizedIngredients.length > 0) {
        query.ingredients = { $all: sanitizedIngredients };
    }

    sortQuery[sortBy] = sort === "asc" ? 1 : -1;

    const recipes = await Recipe.find(query).sort(sortQuery).skip(skip).limit(Number(limit)).populate("comments", ["-__v"]);
    const total = await Recipe.countDocuments(query);
    const totalPages = Math.ceil(total / Number(limit));


    res.status(200).json({
        recipes,
        total,
        totalPages,
        page,
        limit
    });
})





/** Most recipes one ingredient search returns; the page shows every match, so there is no paging. */
const MAX_MATCHES = 120;

/**
 * @desc    recipes that use at least one ingredient the cook has, with what they have and what they'd still need
 * @route   /api/recipes/match?have=rice,onion
 * @method  GET
 * @access  public (premium recipes the caller can't open come back locked, with counts but no ingredient names)
 */
export const getMatches = asyncHandler(async (req: Request<{}, {}, {}, { have?: string | string[] }>, res: Response) => {
    const terms = sanitizeTerms(req.query.have);
    if (!terms.length) {
        res.status(200).json({ recipes: [] });
        return;
    }

    const patterns = terms.map(t => new RegExp(termPattern(t), "i"));
    const candidates = await Recipe.find({ ingredients: { $in: patterns } })
        .select("name image cookTime level premium ingredients")
        .populate<{ comments: { rating: number }[] }>("comments", "rating")
        .lean();

    const mayOpenPremium = await canOpenPremium(req.user);

    const recipes = candidates
        .map(r => {
            const names = r.ingredients.map(ingredientName).filter(n => !isStaple(n));
            const have = names.filter(n => patterns.some(p => p.test(n)));
            const missing = names.filter(n => !patterns.some(p => p.test(n)));
            const ratings = (r.comments ?? []).map(c => Number(c.rating) || 0).filter(n => n > 0);
            const rating = ratings.length ? +(ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : null;
            const locked = r.premium && !mayOpenPremium;
            return {
                id: String(r._id),
                name: r.name,
                image: r.image,
                cookTime: r.cookTime,
                level: r.level,
                premium: r.premium,
                rating,
                haveCount: have.length,
                missingCount: missing.length,
                // A locked recipe's ingredients stay on the server; the counts are enough to place it.
                have: locked ? [] : have,
                missing: locked ? [] : missing,
                locked,
            };
        })
        .filter(r => r.haveCount > 0)
        .sort((a, b) => a.missingCount - b.missingCount || b.haveCount - a.haveCount)
        .slice(0, MAX_MATCHES);

    res.status(200).json({ recipes });
})



/** How long the suggestion list is reused before it is rebuilt from the catalogue. */
const INGREDIENTS_TTL_MS = 5 * 60 * 1000;
let ingredientsCache: { at: number; body: unknown } | null = null;

/**
 * @desc    every ingredient name in the catalogue, each with how many recipes a search for it finds,
 *          plus a few pairs that often go together (search suggestions and starter combinations)
 * @route   /api/recipes/ingredients
 * @method  GET
 * @access  public
 */
export const getIngredientNames = asyncHandler(async (_req: Request, res: Response) => {
    if (ingredientsCache && Date.now() - ingredientsCache.at < INGREDIENTS_TTL_MS) {
        res.status(200).json(ingredientsCache.body);
        return;
    }

    const docs = await Recipe.find().select("ingredients").lean();
    const recipes = docs.map(d => d.ingredients.map(ingredientName).filter(n => n && !isStaple(n)));
    const names = [...new Set(recipes.flat())];

    // Count with the same word match the search uses, so "rice" counts "basmati rice" too.
    const found = new Map<string, Set<number>>();
    for (const name of names) {
        const p = new RegExp(termPattern(name), "i");
        const hits = new Set<number>();
        recipes.forEach((list, i) => { if (list.some(n => p.test(n))) hits.add(i); });
        found.set(name, hits);
    }

    const ingredients = names
        .map(name => ({ name, count: found.get(name)!.size }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    // Starter combinations: the most-shared pairs among common ingredients, no ingredient used twice.
    const top = ingredients.slice(0, 14).map(i => i.name);
    const pairs: { items: [string, string]; count: number }[] = [];
    for (let a = 0; a < top.length; a++) {
        for (let b = a + 1; b < top.length; b++) {
            const A = found.get(top[a])!, B = found.get(top[b])!;
            let count = 0;
            A.forEach(i => { if (B.has(i)) count++; });
            if (count > 0) pairs.push({ items: [top[a], top[b]], count });
        }
    }
    pairs.sort((x, y) => y.count - x.count);
    const used = new Set<string>();
    const combos = pairs.filter(p => {
        if (p.items.some(i => used.has(i))) return false;
        p.items.forEach(i => used.add(i));
        return true;
    }).slice(0, 4);

    const body = { ingredients, combos };
    ingredientsCache = { at: Date.now(), body };
    res.status(200).json(body);
})





/**
 * @desc    get  recipes count
 * @route   /api/recipes/count
 * @method  GET
 * @access  private (admin only)
 */
export const getRecipesCount = asyncHandler(async (req: Request, res: Response) => {
    const count = await Recipe.countDocuments();
    res.status(200).json({ count });
})





/**
 * @desc    get single recipe
 * @route   /api/recipes/:id
 * @method  GET
 * @access  public (premium recipes come back as a locked preview unless the caller may open them)
 */
export const getRecipe = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const { id } = req.params;
    const recipe = await Recipe.findById(id).populate("comments", ["-__v"]);
    if (!recipe) {
        res.status(404).json({ message: "Recipe not found" });
        return;
    }
    if (recipe.premium && !(await canOpenPremium(req.user))) {
        // Enough for the upgrade gate to show what is locked, not enough to cook it.
        const { instructions, ingredients, ...rest } = recipe.toJSON();
        res.status(200).json({ ...rest, ingredients: ingredients.slice(0, PREVIEW_INGREDIENTS), instructions: [], comments: [], locked: true });
        return;
    }
    res.status(200).json(recipe);
})

/** Ingredients a locked premium recipe still shows. */
const PREVIEW_INGREDIENTS = 3;

/** Admins, and members whose subscription is active (the same rule the recipe page applies), see premium recipes in full. */
async function canOpenPremium(user: Request["user"]): Promise<boolean> {
    if (!user) return false;
    if (user.isAdmin) return true;
    const found = await User.findById(user._id).select("subscription").populate<{ subscription: { status: string } | null }>("subscription", "status");
    return found?.subscription?.status === "active";
}






/**
 * @desc    delete recipes
 * @route   /api/recipes/:id
 * @method  DELETE
 * @access  private (admin only)
 */
export const deleteRecipe = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const { id } = req.params;
    const recipe = await Recipe.findById(id);
    if (!recipe) {
        res.status(404).json({ message: "Recipe not found" });
        return;
    }

    await cloudinaryRemoveImage(recipe.image.public_id);
    await Recipe.findByIdAndDelete(id);
    await Comment.deleteMany({ recipeId: id });


    await Activity.create({
        user: req.user?._id,
        action: "DELETED_RECIPE",
        targetId: recipe._id,
        targetModel: "Recipe",
        details: {
            name: recipe.name,
            message: `Admin deleted the recipe: ${recipe.name}`
        }
    });

    res.status(200).json({ message: "Recipe deleted successfully" });
})




/**
 * @desc     update recipe image
 * @route   /api/recipes/upload-image/:recipeId  ||  [:id]
 * @method   PUT
 * @access   private  (admin only)
 */
export const updateRecipeImage = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const { id } = req.params;
    const recipe = await Recipe.findById(id);
    if (!recipe) {
        res.status(404).json({ message: "Recipe not found" });
        return;
    }

    if (!req.file) {
        res.status(400).json({ message: "No image provided." })
        return
    }

    const imagePath = path.join(imgDir, req.file.filename);
    const image = await cloudinaryUploadImage(imagePath);

    await cloudinaryRemoveImage(recipe.image.public_id);
    recipe.image = {
        url: image.secure_url,
        public_id: image.public_id
    }
    await recipe.save();

    fs.unlinkSync(imagePath);

    await Activity.create({
        user: req.user?._id,
        action: "UPDATED_RECIPE_IMAGE",
        targetId: recipe._id,
        targetModel: "Recipe",
        details: {
            imageUrl: image.secure_url,
            message: `Admin updated the image for recipe: ${recipe.name}`
        }
    });

    res.status(200).json(recipe);
})





/**
 * @desc    update recipe
 * @route   /api/recipes/:id
 * @method  PUT
 * @access  private (admin only)
 */
export const updateRecipe = asyncHandler(async (req: Request<{ id: string }, {}, RecipeData>, res: Response) => {

    if (req.body.cookTime) req.body.cookTime = +req.body.cookTime;
    if (req.body.servings) req.body.servings = +req.body.servings;
    if (req.body.premium !== undefined) req.body.premium = Boolean(req.body.premium);

    const { name, description, ingredients, instructions, level, cookTime, servings, premium } = req.body;

    const { id } = req.params;
    const recipe = await Recipe.findById(id);
    if (!recipe) {
        res.status(404).json({ message: "Recipe not found" });
        return;
    }

    const result = validateOptionalRecipe(req.body);
    if (!result.success) {
        const formattedErrors = result.error.issues.map(issue => ({
            field: issue.path.join('.'),
            message: issue.message
        }));

        res.status(400).json({
            message: "Validation failed",
            errors: formattedErrors
        });
        return;
    }

    let ingredientsArray: string[] | undefined;
    if (ingredients !== undefined) {
        if (Array.isArray(ingredients)) {
            ingredientsArray = ingredients as string[];
        } else if (typeof ingredients === "string") {
            ingredientsArray = ingredients.split(",");
        }
    }

    let instructionsArray: string[] | undefined;
    if (instructions !== undefined) {
        if (Array.isArray(instructions)) {
            instructionsArray = instructions as string[];
        } else if (typeof instructions === "string") {
            instructionsArray = instructions.split(",");
        }
    }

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



    await Activity.create({
        user: req.user?._id,
        action: "UPDATED_RECIPE",
        targetId: updatedRecipe?._id,
        targetModel: "Recipe",
        details: {
            updates: req.body,
            message: `Admin updated details for recipe: ${updatedRecipe?.name}`
        }
    });

    res.status(200).json(updatedRecipe);
})






/**
 * @desc    toggle favorite recipe
 * @route   /api/recipes/favorite/:id
 * @method  PUT
 * @access  private (logged in users)
 */
export const toggleFavoriteRecipe = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const { id: recipeId } = req.params;
    const userId = req.user?._id;

    let user = await User.findById(userId);
    if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
    }

    const recipe = await Recipe.findById(recipeId);
    if (!recipe) {
        res.status(404).json({ message: "Recipe not found" });
        return;
    }

    const isFavorite = user.favoriteRecipes.find(id => id.toString() === recipeId);
    if (isFavorite) {
        user = await User.findByIdAndUpdate(userId, { $pull: { favoriteRecipes: recipeId } }, { new: true });
    } else {
        const plan = await getUserPlan(userId!);
        if (plan === "BASIC" && user.favoriteRecipes.length >= MAX_BASIC_RECIPES) {
            res.status(403).json({ message: "Basic plan users can only favorite 10 recipes" });
            return;
        }
        if (plan === "PRO" && user.favoriteRecipes.length >= MAX_PRO_RECIPES) {
            res.status(403).json({ message: "Pro plan users can only favorite 20 recipes" });
            return;
        }
        user = await User.findByIdAndUpdate(userId, { $push: { favoriteRecipes: recipeId } }, { new: true });
    }

    res.status(200).json(user);
})
