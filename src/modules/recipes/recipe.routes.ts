import { createRecipe, deleteRecipe, getIngredientNames, getMatches, getRecipe, getRecipes, getRecipesCount, toggleFavoriteRecipe, updateRecipe, updateRecipeImage } from "./recipe.controller";
import express from "express";
import photoUpload from "@shared/middlewares/upload.middleware";
import validateObjectIds from "@shared/middlewares/validateObjectId";
import { adminRoute, optionalUser, protectedRoute } from "@shared/middlewares/auth.middleware";
const router = express.Router();




router.route("/")
   .post( adminRoute ,photoUpload.single("image") , createRecipe)
   .get(getRecipes)


// Before "/:id", so these names aren't read as a recipe id.
router.get("/match", optionalUser, getMatches)
router.get("/ingredients", getIngredientNames)

   router.route("/:id")
   .delete(validateObjectIds, adminRoute, deleteRecipe)
   .get(validateObjectIds, optionalUser, getRecipe)
   .put(validateObjectIds, adminRoute, updateRecipe)
 

   router.put("/upload-image/:id", adminRoute , validateObjectIds, photoUpload.single("image"), updateRecipeImage)

router.get("/count", adminRoute , getRecipesCount)

router.put("/favorite/:id", protectedRoute , validateObjectIds, toggleFavoriteRecipe)


   export default router