import { Router } from "express";
import { protectedRoute } from "@shared/middlewares/auth.middleware";
import { validateBody } from "@shared/middlewares/validate.middleware";
import { addItemsSchema, updateItemSchema } from "./shopping.validation";
import { addItems, clearList, getList, removeItem, updateItem } from "./shopping.controller";

const router = Router();

router.route("/")
    .get(protectedRoute, getList)
    .delete(protectedRoute, clearList);

router.post("/items", protectedRoute, validateBody(addItemsSchema), addItems);

router.route("/items/:itemId")
    .patch(protectedRoute, validateBody(updateItemSchema), updateItem)
    .delete(protectedRoute, removeItem);

export default router;
