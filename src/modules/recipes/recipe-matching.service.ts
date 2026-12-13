import Recipe from "./recipe.model";
import { canOpenPremium } from "@modules/billing/plans";
import { AuthUser } from "@shared/types/auth";
import { ingredientName, isStaple, sanitizeTerms, termPattern } from "./ingredients";


/** Most recipes one ingredient search returns; the page shows every match, so there is no paging. */
const MAX_MATCHES = 120;

/**
 * Recipes that use at least one ingredient the cook has, with what they have and what they'd still need.
 * Premium recipes the caller can't open come back locked, with counts but no ingredient names.
 */
export const findMatches = async (have: string | string[] | undefined, user: AuthUser | undefined) => {
    const terms = sanitizeTerms(have);
    if (!terms.length) {
        return [];
    }

    const patterns = terms.map(t => new RegExp(termPattern(t), "i"));
    const candidates = await Recipe.find({ ingredients: { $in: patterns } })
        .select("name image cookTime level premium ingredients")
        .populate<{ comments: { rating: number }[] }>("comments", "rating")
        .lean();

    const mayOpenPremium = await canOpenPremium(user);

    return candidates
        .map(r => {
            const names = r.ingredients.map(ingredientName).filter(n => !isStaple(n));
            const have = names.filter(n => patterns.some(p => p.test(n)));
            const missing = names.filter(n => !patterns.some(p => p.test(n)));
            const ratings = (r.comments ?? []).map(c => Number(c.rating) || 0).filter(n => n > 0);
            const rating = ratings.length ? +(ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : null;
            const locked = r.premium && !mayOpenPremium;
            return {
                id: String(r._id),
                name: r.name,
                image: r.image,
                cookTime: r.cookTime,
                level: r.level,
                premium: r.premium,
                rating,
                haveCount: have.length,
                missingCount: missing.length,
                // A locked recipe's ingredients stay on the server; the counts are enough to place it.
                have: locked ? [] : have,
                missing: locked ? [] : missing,
                locked,
            };
        })
        .filter(r => r.haveCount > 0)
        .sort((a, b) => a.missingCount - b.missingCount || b.haveCount - a.haveCount)
        .slice(0, MAX_MATCHES);
};



/** How long the suggestion list is reused before it is rebuilt from the catalogue. */
const INGREDIENTS_TTL_MS = 5 * 60 * 1000;
let ingredientsCache: { at: number; body: unknown } | null = null;

/**
 * Every ingredient name in the catalogue, each with how many recipes a search for it finds,
 * plus a few pairs that often go together (search suggestions and starter combinations).
 */
export const getIngredientSuggestions = async () => {
    if (ingredientsCache && Date.now() - ingredientsCache.at < INGREDIENTS_TTL_MS) {
        return ingredientsCache.body;
    }

    const docs = await Recipe.find().select("ingredients").lean();
    const recipes = docs.map(d => d.ingredients.map(ingredientName).filter(n => n && !isStaple(n)));
    const names = [...new Set(recipes.flat())];

    // Count with the same word match the search uses, so "rice" counts "basmati rice" too.
    const found = new Map<string, Set<number>>();
    for (const name of names) {
        const p = new RegExp(termPattern(name), "i");
        const hits = new Set<number>();
        recipes.forEach((list, i) => { if (list.some(n => p.test(n))) hits.add(i); });
        found.set(name, hits);
    }

    const ingredients = names
        .map(name => ({ name, count: found.get(name)!.size }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    // Starter combinations: the most-shared pairs among common ingredients, no ingredient used twice.
    const top = ingredients.slice(0, 14).map(i => i.name);
    const pairs: { items: [string, string]; count: number }[] = [];
    for (let a = 0; a < top.length; a++) {
        for (let b = a + 1; b < top.length; b++) {
            const A = found.get(top[a])!, B = found.get(top[b])!;
            let count = 0;
            A.forEach(i => { if (B.has(i)) count++; });
            if (count > 0) pairs.push({ items: [top[a], top[b]], count });
        }
    }
    pairs.sort((x, y) => y.count - x.count);
    const used = new Set<string>();
    const combos = pairs.filter(p => {
        if (p.items.some(i => used.has(i))) return false;
        p.items.forEach(i => used.add(i));
        return true;
    }).slice(0, 4);

    const body = { ingredients, combos };
    ingredientsCache = { at: Date.now(), body };
    return body;
};
