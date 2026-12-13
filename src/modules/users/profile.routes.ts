import { deleteUserProfile, getUserProfile } from "./profile.controller";
import { adminRoute, protectedRoute } from "@shared/middlewares/auth.middleware";
import validateObjectIds from "@shared/middlewares/validateObjectId";
import express from "express";
const router = express.Router();

router.route("/:id")
    .get(protectedRoute, validateObjectIds, getUserProfile)
    .delete(adminRoute,validateObjectIds, deleteUserProfile);



export default router;
