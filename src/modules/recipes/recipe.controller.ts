import { Request, Response } from "express"
import * as recipeService from "./recipe.service";
import { findMatches, getIngredientSuggestions } from "./recipe-matching.service";
import { sanitizeTerms } from "./ingredients";
import { RecipeFilter } from "./recipe.types";
import { consumeSearch, getQuota, resolveAllowance } from "@modules/usage/searchQuota.service";
import { searcherFrom } from "@modules/usage/searcher";
import { RecipeCreateInput, RecipeUpdateInput } from "./recipe.validation";



/**
 * @desc    create new Recipe
 * @route   /api/recipes
 * @method  POST
 * @access  private (admin only)
 */
export const createRecipe = async (req: Request<{}, {}, RecipeCreateInput>, res: Response) => {
    const result = await recipeService.createRecipe(req.body, req.file!.path, req.user?._id);
    res.status(201).json(result);
}



/**
 * @desc   get recipes
 * @route   /api/recipes
 * @method  GET
 * @access  public 
 */
export const getRecipes = async (req: Request<{}, {}, {}, RecipeFilter>, res: Response) => {
    const result = await recipeService.listRecipes(req.query);
    res.status(200).json(result);
}



/**
 * @desc    recipes that use at least one ingredient the cook has, with what they have and what they'd still need;
 *          each new ingredient set counts against the caller's daily search limit (429 once it is used up)
 * @route   /api/recipes/match?have=rice,onion
 * @method  GET
 * @access  public (premium recipes the caller can't open come back locked, with counts but no ingredient names)
 */
export const getMatches = async (req: Request<{}, {}, {}, { have?: string | string[] }>, res: Response) => {
    const terms = sanitizeTerms(req.query.have);
    if (!terms.length) {
        res.status(200).json({ recipes: [] });
        return;
    }
    const allowance = await resolveAllowance(searcherFrom(req, res));
    const quota = await consumeSearch(allowance, terms);
    res.status(200).json({ recipes: await findMatches(terms, req.user), quota });
}



/**
 * @desc    how many ingredient searches the caller has left today (counts nothing)
 * @route   /api/recipes/match/quota
 * @method  GET
 * @access  public
 */
export const getSearchQuota = async (req: Request, res: Response) => {
    const allowance = await resolveAllowance(searcherFrom(req, res));
    res.status(200).json({ quota: await getQuota(allowance) });
}



/**
 * @desc    every ingredient name in the catalogue, each with how many recipes a search for it finds,
 *          plus a few pairs that often go together (search suggestions and starter combinations)
 * @route   /api/recipes/ingredients
 * @method  GET
 * @access  public
 */
export const getIngredientNames = async (_req: Request, res: Response) => {
    const result = await getIngredientSuggestions();
    res.status(200).json(result);
}



/**
 * @desc    get  recipes count
 * @route   /api/recipes/count
 * @method  GET
 * @access  private (admin only)
 */
export const getRecipesCount = async (req: Request, res: Response) => {
    res.status(200).json({ count: await recipeService.countRecipes() });
}



/**
 * @desc    get single recipe
 * @route   /api/recipes/:id
 * @method  GET
 * @access  public (premium recipes come back as a locked preview unless the caller may open them)
 */
export const getRecipe = async (req: Request<{ id: string }>, res: Response) => {
    const result = await recipeService.getRecipe(req.params.id, req.user);
    res.status(200).json(result);
}



/**
 * @desc    delete recipes
 * @route   /api/recipes/:id
 * @method  DELETE
 * @access  private (admin only)
 */
export const deleteRecipe = async (req: Request<{ id: string }>, res: Response) => {
    await recipeService.deleteRecipe(req.params.id, req.user?._id);
    res.status(200).json({ message: "Recipe deleted successfully" });
}



/**
 * @desc     update recipe image
 * @route   /api/recipes/upload-image/:recipeId  ||  [:id]
 * @method   PUT
 * @access   private  (admin only)
 */
export const updateRecipeImage = async (req: Request<{ id: string }>, res: Response) => {
    const result = await recipeService.updateRecipeImage(req.params.id, req.file!.path, req.user?._id);
    res.status(200).json(result);
}



/**
 * @desc    update recipe
 * @route   /api/recipes/:id
 * @method  PUT
 * @access  private (admin only)
 */
export const updateRecipe = async (req: Request<{ id: string }, {}, RecipeUpdateInput>, res: Response) => {
    const result = await recipeService.updateRecipe(req.params.id, req.body, req.user?._id);
    res.status(200).json(result);
}



/**
 * @desc    toggle favorite recipe
 * @route   /api/recipes/favorite/:id
 * @method  PUT
 * @access  private (logged in users)
 */
export const toggleFavoriteRecipe = async (req: Request<{ id: string }>, res: Response) => {
    const result = await recipeService.toggleFavorite(req.user?._id, req.params.id);
    res.status(200).json(result);
}
