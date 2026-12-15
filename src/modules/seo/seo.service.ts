import Recipe from "@modules/recipes/recipe.model";
import { clientUrl } from "@shared/utils/client-url";


/** What a link preview needs to know about a recipe. */
export interface SharedRecipe {
    _id: { toString(): string };
    name: string;
    description: string;
    image?: { url?: string };
    premium: boolean;
    cookTime: number;
    servings: number;
}

const SITE = {
    title: "Wasfa · Cook with what you have",
    description: "Tell Wasfa what's in your kitchen and get recipes you can cook tonight.",
};

/** Link previews look best at 1200×630, the size Facebook, WhatsApp and X ask for. */
const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

const escapeHtml = (text: string) =>
    text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A Cloudinary image, cropped to the link-preview size; any other URL is kept as it is. */
export const ogImage = (url: string) =>
    /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(url)
        ? url.replace("/image/upload/", `/image/upload/c_fill,w_${OG_WIDTH},h_${OG_HEIGHT},g_auto,f_jpg,q_auto/`)
        : url;


/**
 * The page a link-preview bot (WhatsApp, Facebook, X, …) gets for /recipe/:id: those bots don't run
 * the app's JavaScript, so the tags have to be in the HTML. People who land here are sent on to the app.
 * Name, description and photo are public even for premium recipes (the locked preview shows them too).
 */
export const recipeSharePage = (recipe: SharedRecipe | null): string => {
    const url = recipe ? clientUrl(`/recipe/${recipe._id.toString()}`) : clientUrl("/");
    const title = recipe ? `${recipe.name} · Wasfa recipe` : SITE.title;
    const description = recipe
        ? [recipe.description, `${recipe.cookTime} min`, `Serves ${recipe.servings}`, recipe.premium ? "Members’ recipe" : ""]
            .filter(Boolean).join(" · ")
        : SITE.description;
    const image = recipe?.image?.url ? ogImage(recipe.image.url) : clientUrl("/og-default.png");

    const meta = [
        ["name", "description", description],
        ["property", "og:type", recipe ? "article" : "website"],
        ["property", "og:site_name", "Wasfa"],
        ["property", "og:title", title],
        ["property", "og:description", description],
        ["property", "og:url", url],
        ["property", "og:image", image],
        ["property", "og:image:width", String(OG_WIDTH)],
        ["property", "og:image:height", String(OG_HEIGHT)],
        ["name", "twitter:card", "summary_large_image"],
        ["name", "twitter:title", title],
        ["name", "twitter:description", description],
        ["name", "twitter:image", image],
    ].map(([attr, key, value]) => `    <meta ${attr}="${key}" content="${escapeHtml(value)}" />`).join("\n");

    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(title)}</title>
${meta}
    <link rel="canonical" href="${escapeHtml(url)}" />
    <meta http-equiv="refresh" content="0; url=${escapeHtml(url)}" />
  </head>
  <body>
    <p><a href="${escapeHtml(url)}">${recipe ? "Open the recipe" : "Open Wasfa"}</a></p>
  </body>
</html>
`;
};


/** The recipe a share link points at, or null when there's no such recipe. */
export const findSharedRecipe = async (id: string): Promise<SharedRecipe | null> =>
    Recipe.findById(id).select("name description image premium cookTime servings").lean<SharedRecipe>();


/** Public pages worth indexing. Premium recipes are left out: visitors are sent to the upgrade gate. */
export const sitemapXml = async (): Promise<string> => {
    const recipes = await Recipe.find({ premium: false }).select("_id updatedAt").lean<{ _id: unknown; updatedAt?: Date }[]>();
    const urls = [
        ...["/", "/search", "/plans"].map(path => `  <url><loc>${escapeHtml(clientUrl(path))}</loc></url>`),
        ...recipes.map(r => {
            const lastmod = r.updatedAt ? `<lastmod>${r.updatedAt.toISOString().slice(0, 10)}</lastmod>` : "";
            return `  <url><loc>${escapeHtml(clientUrl(`/recipe/${String(r._id)}`))}</loc>${lastmod}</url>`;
        }),
    ];
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
};


/** Account, billing and admin pages are private or useless in search results. */
const PRIVATE_PATHS = ["/admin", "/profile", "/favorites", "/success", "/cancel", "/upgrade", "/banned", "/users/", "/auth/"];

export const robotsTxt = (): string =>
    ["User-agent: *", "Allow: /", ...PRIVATE_PATHS.map(p => `Disallow: ${p}`), "", `Sitemap: ${clientUrl("/sitemap.xml")}`, ""].join("\n");
