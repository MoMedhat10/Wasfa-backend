import { Router } from "express";
import { getRecipeSharePage, getRobots, getSitemap } from "./seo.controller";

const router = Router();

router.get("/share/recipe/:id", getRecipeSharePage);
router.get("/sitemap.xml", getSitemap);
router.get("/robots.txt", getRobots);

export default router;
