
import { Router } from "express";
import { adminRoute } from "@shared/middlewares/auth.middleware";
import { getAllUsers, toggleBanUser } from "./users.controller";
import validateObjectIds from "@shared/middlewares/validateObjectId";

const router = Router();
router.get("/", adminRoute, getAllUsers);
router.put("/toggle-ban/:id", adminRoute, validateObjectIds, toggleBanUser);

export default router;
