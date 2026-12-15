import { createRecipe, deleteRecipe, getIngredientNames, getMatches, getRecipe, getSearchQuota, getRecipes, getRecipesCount, toggleFavoriteRecipe, updateRecipe, updateRecipeImage } from "./recipe.controller";
import express from "express";
import photoUpload, { requireUpload } from "@shared/middlewares/upload.middleware";
import { validateBody } from "@shared/middlewares/validate.middleware";
import { recipeCreateSchema, recipeUpdateSchema } from "./recipe.validation";
import validateObjectIds from "@shared/middlewares/validateObjectId";
import { adminRoute, optionalUser, protectedRoute } from "@shared/middlewares/auth.middleware";
const router = express.Router();




router.route("/")
   .post( adminRoute ,photoUpload.single("image") , requireUpload, validateBody(recipeCreateSchema), createRecipe)
   .get(getRecipes)


// Before "/:id", so these names aren't read as a recipe id.
router.get("/match", optionalUser, getMatches)
router.get("/match/quota", optionalUser, getSearchQuota)
router.get("/ingredients", getIngredientNames)
router.get("/count", adminRoute , getRecipesCount)

   router.route("/:id")
   .delete(validateObjectIds, adminRoute, deleteRecipe)
   .get(validateObjectIds, optionalUser, getRecipe)
   .put(validateObjectIds, adminRoute, validateBody(recipeUpdateSchema), updateRecipe)
 

   router.put("/upload-image/:id", adminRoute , validateObjectIds, photoUpload.single("image"), requireUpload, updateRecipeImage)

router.put("/favorite/:id", protectedRoute , validateObjectIds, toggleFavoriteRecipe)


   export default router