/**
 * Mock-data seeder for local/manual testing.
 *
 *   npm run seed                 # add 50 recipes + seed users + comments
 *   npm run seed -- --count 120  # add a custom number of recipes
 *   npm run seed -- --reset      # remove previous seed data first, then seed
 *   npm run seed:clean           # remove ONLY seeded data
 *   npm run seed -- --dry-run    # generate + validate against the schemas, no DB connection
 *
 * Every seeded document is tagged so it can be removed without touching real data:
 *   - recipes:  image.public_id starts with "seed/"
 *   - users:    email ends with "@seed.wasfa.test"
 *   - comments: belong to a seeded recipe or a seeded user
 *
 * Inserts go through the real Mongoose models, so schema validation runs.
 */
import "dotenv/config";
import mongoose, { Types } from "mongoose";
import bcrypt from "bcryptjs";
import { faker } from "@faker-js/faker";
import Recipe from "@modules/recipes/recipe.model";
import Comment from "@modules/comments/comment.model";
import User from "@modules/users/user.model";

const SEED_PUBLIC_ID_PREFIX = "seed/";
const SEED_PUBLIC_ID_REGEX = /^seed\//;
const SEED_EMAIL_DOMAIN = "@seed.wasfa.test";
const SEED_EMAIL_REGEX = /@seed\.wasfa\.test$/;
const SEED_USER_COUNT = 10;

const NAME_MAX = 20;
const DESCRIPTION_MAX = 100;

const CURATED_DISHES = [
    "Koshari", "Molokhia", "Ful Medames", "Shakshuka", "Fattoush", "Tabbouleh",
    "Mahshi", "Hawawshi", "Om Ali", "Basbousa", "Kunafa", "Falafel", "Hummus",
    "Baba Ganoush", "Mansaf", "Kabsa", "Maqluba", "Fatteh", "Kofta Kebab",
    "Lentil Soup", "Chicken Shawarma", "Beef Shawarma", "Moussaka", "Feteer",
    "Roz Bel Laban", "Mulukhiyah Rabbit", "Stuffed Pigeon", "Sayadeya",
    "Bamia Stew", "Kebda Eskandarani", "Taameya", "Mombar", "Qatayef",
    "Mahalabia", "Halawet El Jibn", "Lamb Tagine", "Chicken Biryani",
    "Pad Thai", "Ramen", "Margherita Pizza", "Spaghetti Carbonara",
    "Beef Tacos", "Caesar Salad", "Greek Salad", "Banana Bread",
    "Pancakes", "French Toast", "Tiramisu", "Cheesecake", "Brownies",
];

const UNIT_STYLES: Array<{ qty: string[]; unit: string[] }> = [
    { qty: ["1", "2", "3", "1/2", "1/4", "3/4", "1 1/2"], unit: ["cup", "cups", "tbsp", "tsp"] },
    { qty: ["100", "150", "200", "250", "500"], unit: ["g", "ml"] },
    { qty: ["1", "2", "3", "4"], unit: ["cloves", "slices", "pieces", "cans", "pinch", ""] },
];

const INSTRUCTION_STEPS = [
    "Preheat the oven to 180°C.",
    "Rinse and drain the vegetables well.",
    "Heat the oil in a large pan over medium heat.",
    "Sauté the onions until soft and golden.",
    "Add the garlic and cook for one minute.",
    "Stir in the spices and toast until fragrant.",
    "Add the remaining ingredients and mix thoroughly.",
    "Bring to a boil, then reduce the heat and simmer.",
    "Cover and cook, stirring occasionally.",
    "Season with salt and pepper to taste.",
    "Transfer to a baking dish and bake until golden.",
    "Let it rest for 10 minutes before serving.",
    "Garnish with fresh herbs.",
    "Serve warm with bread or rice.",
];

const REVIEW_BODIES: Record<number, string[]> = {
    1: ["Didn't work for me at all.", "Too bland, would not make again.", "The timings were way off."],
    2: ["Okay, but needed a lot of tweaking.", "A bit too salty for my taste.", "Not bad, not great."],
    3: ["Decent weeknight dinner.", "Good base recipe, I added more spice.", "Fine, kids ate it."],
    4: ["Really tasty, will make again!", "Great flavour, easy to follow.", "Family loved it."],
    5: ["Absolutely delicious!", "Best version I've tried.", "Perfect, exactly like my grandmother's.", "A new favourite in our house."],
};

// ---------------------------------------------------------------------------

function parseArgs() {
    const args = process.argv.slice(2);
    const countIdx = args.indexOf("--count");
    const count = countIdx >= 0 ? Number(args[countIdx + 1]) : 50;
    if (!Number.isInteger(count) || count < 1) {
        throw new Error(`--count must be a positive integer, got "${args[countIdx + 1]}"`);
    }
    return {
        clean: args.includes("--clean"),
        reset: args.includes("--reset"),
        dryRun: args.includes("--dry-run"),
        count,
    };
}

function truncateAtWord(text: string, max: number): string {
    if (text.length <= max) return text;
    const cut = text.slice(0, max - 1);
    const lastSpace = cut.lastIndexOf(" ");
    return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\s]+$/, "") + "…";
}

function makeNameGenerator() {
    const used = new Set<string>();
    const pool = faker.helpers.shuffle([...CURATED_DISHES]);
    return (): string => {
        while (pool.length) {
            const name = pool.pop()!;
            if (!used.has(name)) { used.add(name); return name; }
        }
        for (let i = 0; i < 50; i++) {
            const name = faker.food.dish();
            if (name.length <= NAME_MAX && !used.has(name)) { used.add(name); return name; }
        }
        // Fallback: guaranteed unique, still ≤ 20 chars.
        const name = `${faker.food.ethnicCategory().split(" ")[0]} Dish ${used.size + 1}`.slice(0, NAME_MAX);
        used.add(name);
        return name;
    };
}

function makeIngredient(): string {
    const style = faker.helpers.arrayElement(UNIT_STYLES);
    const qty = faker.helpers.arrayElement(style.qty);
    const unit = faker.helpers.arrayElement(style.unit);
    const item = faker.food.ingredient().toLowerCase();
    return [qty, unit, item].filter(Boolean).join(" ");
}

function makeCookTime(index: number): number {
    // Rotate through the API's quick / medium / long buckets so each filter has data.
    switch (index % 3) {
        case 0: return faker.number.int({ min: 5, max: 30 });
        case 1: return faker.number.int({ min: 31, max: 60 });
        default: return faker.number.int({ min: 61, max: 180 });
    }
}

function makeRecipe(index: number, nextName: () => string) {
    const createdAt = faker.date.past({ years: 1 });
    const seedId = faker.string.uuid();
    return {
        name: nextName(),
        description: truncateAtWord(faker.food.description(), DESCRIPTION_MAX),
        image: {
            url: `https://picsum.photos/seed/${seedId}/800/600`,
            public_id: `${SEED_PUBLIC_ID_PREFIX}${seedId}`,
        },
        ingredients: Array.from({ length: faker.number.int({ min: 4, max: 10 }) }, makeIngredient),
        instructions: faker.helpers.arrayElements(INSTRUCTION_STEPS, { min: 3, max: 8 }),
        cookTime: makeCookTime(index),
        servings: faker.number.int({ min: 1, max: 20 }),
        level: faker.helpers.arrayElement(["Easy", "Intermediate", "Hard"] as const),
        premium: faker.datatype.boolean({ probability: 0.3 }),
        createdAt,
        updatedAt: faker.date.between({ from: createdAt, to: new Date() }),
    };
}

function makeRating(): number {
    return faker.helpers.weightedArrayElement([
        { weight: 1, value: 1 },
        { weight: 1, value: 2 },
        { weight: 2, value: 3 },
        { weight: 4, value: 4 },
        { weight: 5, value: 5 },
    ]);
}

// ---------------------------------------------------------------------------

async function clean() {
    const recipeIds = (await Recipe.find({ "image.public_id": SEED_PUBLIC_ID_REGEX }).select("_id").lean())
        .map((r) => r._id);
    const userIds = (await User.find({ email: SEED_EMAIL_REGEX }).select("_id").lean()).map((u) => u._id);

    const comments = await Comment.deleteMany({
        $or: [{ recipeId: { $in: recipeIds } }, { userId: { $in: userIds } }],
    });
    // IUser.favoriteRecipes is typed as schema config, so build these untyped.
    const favoritesFilter: Record<string, unknown> = { favoriteRecipes: { $in: recipeIds } };
    const favoritesPull: Record<string, unknown> = { $pull: { favoriteRecipes: { $in: recipeIds } } };
    const favorites = await User.updateMany(favoritesFilter, favoritesPull);
    const recipes = await Recipe.deleteMany({ _id: { $in: recipeIds } });
    const users = await User.deleteMany({ _id: { $in: userIds } });

    console.log("Removed seed data:");
    console.log(`  recipes:  ${recipes.deletedCount}`);
    console.log(`  users:    ${users.deletedCount}`);
    console.log(`  comments: ${comments.deletedCount}`);
    console.log(`  favorites cleared on ${favorites.modifiedCount} user(s)`);
}

async function getOrCreateSeedUsers() {
    const existing = await User.find({ email: SEED_EMAIL_REGEX }).select("_id username").lean();
    if (existing.length >= SEED_USER_COUNT) return existing;

    const password = await bcrypt.hash(faker.internet.password({ length: 16 }), 10);
    const taken = new Set(existing.map((u) => u.username));
    const toCreate = [];
    for (let n = 1; toCreate.length + existing.length < SEED_USER_COUNT; n++) {
        const username = `seed_${n}`;
        if (taken.has(username)) continue;
        toCreate.push({ username, email: `${username}${SEED_EMAIL_DOMAIN}`, password, isVerified: true });
    }
    const created = await User.insertMany(toCreate);
    return [...existing, ...created.map((u) => ({ _id: u._id, username: u.username }))];
}

async function seed(count: number) {
    const users = await getOrCreateSeedUsers();

    const nextName = makeNameGenerator();
    const recipes = await Recipe.insertMany(Array.from({ length: count }, (_, i) => makeRecipe(i, nextName)));

    const comments: Array<Record<string, unknown>> = [];
    for (const recipe of recipes) {
        // ~15% of recipes keep zero reviews so the "New" state is still testable.
        if (faker.datatype.boolean({ probability: 0.15 })) continue;
        const authors = faker.helpers.arrayElements(users, { min: 1, max: Math.min(8, users.length) });
        for (const author of authors) {
            const rating = makeRating();
            const createdAt = faker.date.between({ from: recipe.get("createdAt") as Date, to: new Date() });
            comments.push({
                recipeId: recipe._id as Types.ObjectId,
                userId: author._id,
                username: author.username,
                body: faker.helpers.arrayElement(REVIEW_BODIES[rating]),
                rating,
                createdAt,
                updatedAt: createdAt,
            });
        }
    }
    await Comment.insertMany(comments);

    const bucket = (min: number, max: number) =>
        recipes.filter((r) => r.cookTime >= min && r.cookTime <= max).length;
    console.log("Seeded:");
    console.log(`  recipes:  ${recipes.length} (premium ${recipes.filter((r) => r.premium).length}, free ${recipes.filter((r) => !r.premium).length})`);
    console.log(`            quick ${bucket(0, 30)}, medium ${bucket(31, 60)}, long ${bucket(61, Infinity)}`);
    console.log(`  users:    ${users.length} seed authors`);
    console.log(`  comments: ${comments.length}`);
}

function dryRun(count: number) {
    const nextName = makeNameGenerator();
    const docs = Array.from({ length: count }, (_, i) => new Recipe(makeRecipe(i, nextName)));
    const errors = docs.flatMap((d) => {
        const err = d.validateSync();
        return err ? [`${d.name}: ${err.message}`] : [];
    });
    const sampleComment = new Comment({
        recipeId: docs[0]._id, userId: new Types.ObjectId(), username: "seed_1",
        body: faker.helpers.arrayElement(REVIEW_BODIES[5]), rating: makeRating(),
    }).validateSync();
    if (sampleComment) errors.push(`comment: ${sampleComment.message}`);

    console.log(JSON.stringify(docs[0].toObject({ virtuals: false }), null, 2));
    console.log(`Validated ${docs.length} recipes: ${errors.length ? `${errors.length} error(s)` : "all valid"}`);
    errors.forEach((e) => console.log(`  ${e}`));
    if (errors.length) process.exitCode = 1;
}

async function main() {
    const { clean: cleanOnly, reset, dryRun: isDryRun, count } = parseArgs();
    if (isDryRun) return dryRun(count);
    if (!process.env.DB_URI) throw new Error("DB_URI is not set (check Wasfa-backend/.env)");

    await mongoose.connect(process.env.DB_URI);
    console.log(`Connected to database "${mongoose.connection.name}"`);

    try {
        if (cleanOnly || reset) await clean();
        if (!cleanOnly) await seed(count);
    } finally {
        await mongoose.disconnect();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
