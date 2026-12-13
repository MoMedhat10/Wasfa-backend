import { Router } from "express";
import { adminRoute } from "@shared/middlewares/auth.middleware";
import { getDashboardStats } from "./stats.controller";

const router = Router();
router.get("/", adminRoute, getDashboardStats);

export default router;
