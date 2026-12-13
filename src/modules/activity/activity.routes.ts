import express from "express";
import { getRecentActivities } from "./activity.controller";
import { adminRoute } from "@shared/middlewares/auth.middleware";


const router = express.Router();
router.route("/")
    .get(adminRoute, getRecentActivities);

export default router;
