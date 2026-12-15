import { Request, Response } from "express";
import mongoose from "mongoose";
import { findSharedRecipe, recipeSharePage, robotsTxt, sitemapXml } from "./seo.service";


/**
 * @desc    a recipe's link-preview page (title, description, photo) for bots that don't run JavaScript;
 *          Vercel sends only those bots here (see vercel.json in the frontend)
 * @route   /api/share/recipe/:id
 * @method  GET
 * @access  public
 */
export const getRecipeSharePage = async (req: Request<{ id: string }>, res: Response) => {
    const recipe = mongoose.Types.ObjectId.isValid(req.params.id) ? await findSharedRecipe(req.params.id) : null;
    res.status(recipe ? 200 : 404)
        .set("Cache-Control", "public, max-age=3600")
        .type("html")
        .send(recipeSharePage(recipe));
}


/**
 * @desc    sitemap of the public pages and every free recipe (served at /sitemap.xml through Vercel)
 * @route   /api/sitemap.xml
 * @method  GET
 * @access  public
 */
export const getSitemap = async (_req: Request, res: Response) => {
    res.status(200).set("Cache-Control", "public, max-age=3600").type("application/xml").send(await sitemapXml());
}


/**
 * @desc    crawl rules (served at /robots.txt through Vercel)
 * @route   /api/robots.txt
 * @method  GET
 * @access  public
 */
export const getRobots = (_req: Request, res: Response) => {
    res.status(200).set("Cache-Control", "public, max-age=86400").type("text/plain").send(robotsTxt());
}
