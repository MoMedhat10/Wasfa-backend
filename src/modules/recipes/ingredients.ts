/**
 * Ingredient lines are stored as free text with a quantity in front ("2 cups basmati rice").
 * These helpers reduce a line to the thing itself and match what a cook says they have
 * ("rice") against it, so search by ingredient works on real data.
 */

const FRACTIONS = "½¼¾⅓⅔⅛⅜⅝⅞";
const NUMBER = String.raw`(?:\d+(?:[.,]\d+)?(?:\s+\d+\/\d+|\/\d+)?[${FRACTIONS}]?|[${FRACTIONS}])`;
const UNITS = [
    "cups?", "tbsps?", "tablespoons?", "tsps?", "teaspoons?",
    "kg", "g", "grams?", "mg", "ml", "l", "litres?", "liters?",
    "oz", "ounces?", "lbs?", "pounds?",
    "cloves?", "pinch(?:es)?", "cans?", "slices?", "pieces?", "bunch(?:es)?",
    "handfuls?", "sticks?", "sprigs?", "stalks?", "heads?", "packets?",
].join("|");

// Same rule as the recipe page's splitQuantity (Wasfa/src/features/recipe/utils/quantity.ts).
const LEADING_QUANTITY = new RegExp(
    String.raw`^\s*${NUMBER}(?:\s*(?:-|–|to)\s*${NUMBER})?(?:\s*(?:${UNITS})\b\.?)?\s+(?:of\s+)?(.+)$`,
    "i",
);

/** "2 cups basmati rice (rinsed), drained" → "basmati rice". */
export function ingredientName(line: string): string {
    const m = LEADING_QUANTITY.exec(line);
    const name = (m ? m[1] : line)
        .replace(/\([^)]*\)/g, " ")
        .split(",")[0]
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
    return name || line.toLowerCase().trim();
}

/** Pantry basics the search assumes every kitchen has ("Salt, oil & spices assumed"). */
const STAPLE_WORDS = new Set([
    "salt", "pepper", "peppercorns", "water", "oil", "cumin", "paprika", "turmeric", "cinnamon",
    "cardamom", "nutmeg", "allspice", "cayenne", "bay", "leaf", "leaves", "spices", "spice",
]);
/** Words that may sit beside a staple without making it something else ("freshly ground black pepper"). */
const STAPLE_FILLER = new Set([
    "ground", "sea", "kosher", "fine", "coarse", "table", "black", "white", "freshly", "fresh", "cracked",
    "to", "taste", "and", "or", "of", "a", "some", "extra", "virgin", "olive", "vegetable", "sunflower",
    "canola", "cooking", "neutral", "powder", "smoked", "sweet", "cold", "warm", "boiling", "for",
    "frying", "as", "needed", "dried", "mixed",
]);

export function isStaple(name: string): boolean {
    const words = name.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    const rest = words.filter(w => !STAPLE_FILLER.has(w));
    return rest.length > 0 && rest.every(w => STAPLE_WORDS.has(w));
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A whole-word pattern for one search term that also accepts simple plurals:
 * "egg" finds "eggs", "tomatoes" finds "tomato", "rice" never finds "licorice".
 */
export function termPattern(term: string): string {
    const stems = new Set([term]);
    if (term.length > 3 && term.endsWith("s")) stems.add(term.slice(0, -1));
    if (term.length > 4 && term.endsWith("es")) stems.add(term.slice(0, -2));
    const alt = [...stems].map(escapeRegex).join("|");
    return String.raw`\b(?:${alt})(?:e?s)?\b`;
}

/** Trims, lowercases and de-duplicates what the cook typed; drops anything that isn't a plausible ingredient. */
export function sanitizeTerms(raw: string | string[] | undefined, max = 15): string[] {
    const parts = (Array.isArray(raw) ? raw : String(raw ?? "").split(","))
        .map(s => String(s).toLowerCase().replace(/\s+/g, " ").trim())
        .filter(s => s.length > 0 && s.length <= 40);
    return [...new Set(parts)].slice(0, max);
}
