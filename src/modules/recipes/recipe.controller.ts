import { Request, Response } from "express"
import asyncHandler from "express-async-handler";
import * as recipeService from "./recipe.service";
import { findMatches, getIngredientSuggestions } from "./recipe-matching.service";
import { RecipeFilter } from "./recipe.types";
import { RecipeCreateInput, RecipeUpdateInput } from "./recipe.validation";



/**
 * @desc    create new Recipe
 * @route   /api/recipes
 * @method  POST
 * @access  private (admin only)
 */
export const createRecipe = asyncHandler(async (req: Request<{}, {}, RecipeCreateInput>, res: Response) => {
    res.status(201).json(await recipeService.createRecipe(req.body, req.file!.path, req.user?._id));
})



/**
 * @desc   get recipes
 * @route   /api/recipes
 * @method  GET
 * @access  public 
 */
export const getRecipes = asyncHandler(async (req: Request<{}, {}, {}, RecipeFilter>, res: Response) => {
    res.status(200).json(await recipeService.listRecipes(req.query));
})



/**
 * @desc    recipes that use at least one ingredient the cook has, with what they have and what they'd still need
 * @route   /api/recipes/match?have=rice,onion
 * @method  GET
 * @access  public (premium recipes the caller can't open come back locked, with counts but no ingredient names)
 */
export const getMatches = asyncHandler(async (req: Request<{}, {}, {}, { have?: string | string[] }>, res: Response) => {
    res.status(200).json({ recipes: await findMatches(req.query.have, req.user) });
})



/**
 * @desc    every ingredient name in the catalogue, each with how many recipes a search for it finds,
 *          plus a few pairs that often go together (search suggestions and starter combinations)
 * @route   /api/recipes/ingredients
 * @method  GET
 * @access  public
 */
export const getIngredientNames = asyncHandler(async (_req: Request, res: Response) => {
    res.status(200).json(await getIngredientSuggestions());
})



/**
 * @desc    get  recipes count
 * @route   /api/recipes/count
 * @method  GET
 * @access  private (admin only)
 */
export const getRecipesCount = asyncHandler(async (req: Request, res: Response) => {
    res.status(200).json({ count: await recipeService.countRecipes() });
})



/**
 * @desc    get single recipe
 * @route   /api/recipes/:id
 * @method  GET
 * @access  public (premium recipes come back as a locked preview unless the caller may open them)
 */
export const getRecipe = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    res.status(200).json(await recipeService.getRecipe(req.params.id, req.user));
})



/**
 * @desc    delete recipes
 * @route   /api/recipes/:id
 * @method  DELETE
 * @access  private (admin only)
 */
export const deleteRecipe = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    await recipeService.deleteRecipe(req.params.id, req.user?._id);
    res.status(200).json({ message: "Recipe deleted successfully" });
})



/**
 * @desc     update recipe image
 * @route   /api/recipes/upload-image/:recipeId  ||  [:id]
 * @method   PUT
 * @access   private  (admin only)
 */
export const updateRecipeImage = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    res.status(200).json(await recipeService.updateRecipeImage(req.params.id, req.file!.path, req.user?._id));
})



/**
 * @desc    update recipe
 * @route   /api/recipes/:id
 * @method  PUT
 * @access  private (admin only)
 */
export const updateRecipe = asyncHandler(async (req: Request<{ id: string }, {}, RecipeUpdateInput>, res: Response) => {
    res.status(200).json(await recipeService.updateRecipe(req.params.id, req.body, req.user?._id));
})



/**
 * @desc    toggle favorite recipe
 * @route   /api/recipes/favorite/:id
 * @method  PUT
 * @access  private (logged in users)
 */
export const toggleFavoriteRecipe = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    res.status(200).json(await recipeService.toggleFavorite(req.user?._id, req.params.id));
})
