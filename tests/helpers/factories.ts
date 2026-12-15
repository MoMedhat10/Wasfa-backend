/**
 * Factories: create real documents in the test database with sensible defaults.
 *
 *   const user  = await createUser();                         // verified, not admin
 *   const admin = await createUser({ isAdmin: true });
 *   const pro   = await createUser({ plan: "PRO" });           // with an active subscription
 *   const recipe = await createRecipe({ premium: true });
 *   const comment = await createComment({ user, recipe, rating: 4 });
 *
 * Pass only the fields a test cares about; everything else gets a valid default.
 * Every call makes a fresh document (unique email/username), so tests never collide.
 * Needs useTestDb() in the same file.
 */
import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import User from "@modules/users/user.model";
import Recipe from "@modules/recipes/recipe.model";
import Comment from "@modules/comments/comment.model";
import Subscription from "@modules/billing/subscription.model";

/** The plain-text password every factory user has, so tests can log in with it. */
export const TEST_PASSWORD = "Passw0rd!";

let counter = 0;
const next = () => ++counter;

// ---------- users ----------

export interface UserOverrides {
    username?: string;
    email?: string;
    /** Plain text; stored hashed, like the real register flow does. null: a Google-only account. */
    password?: string | null;
    googleId?: string;
    isVerified?: boolean;
    isAdmin?: boolean;
    isBanned?: boolean;
    stripeCustomerId?: string | null;
    /** Shortcut: also create an active subscription on that plan. */
    plan?: "BASIC" | "PRO";
}

export async function createUser(overrides: UserOverrides = {}) {
    const n = next();
    const { password = TEST_PASSWORD, plan, ...fields } = overrides;

    const user = await User.create({
        username: `user_${n}`,
        email: `user${n}@example.com`,
        // 4 bcrypt rounds instead of 10: same behaviour, much faster tests.
        password: password === null ? null : await bcrypt.hash(password, 4),
        isVerified: true,
        ...fields,
    });

    if (plan) {
        await createSubscription({ user, plan });
    }

    return (await User.findById(user._id))!;
}

// ---------- subscriptions ----------

export interface SubscriptionOverrides {
    user: { _id: Types.ObjectId };
    plan?: "BASIC" | "PRO";
    /** Any Stripe status: "active", "trialing", "past_due", "canceled", … */
    status?: string;
    stripePriceId?: string;
    currentPeriodEnd?: Date;
}

/** Creates a subscription AND links it to the user, as the Stripe webhook does. */
export async function createSubscription({ user, plan = "BASIC", status = "active", ...fields }: SubscriptionOverrides) {
    const priceId = plan === "PRO" ? process.env.STRIPE_PRO_PLAN_PRICE_ID : process.env.STRIPE_BASIC_PLAN_PRICE_ID;

    const subscription = await Subscription.create({
        user: user._id,
        stripeSubscriptionId: `sub_test_${next()}`,
        stripePriceId: priceId,
        status,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        ...fields,
    });

    await User.findByIdAndUpdate(user._id, { subscription: subscription._id });
    return subscription;
}

// ---------- recipes ----------

export interface RecipeOverrides {
    name?: string;
    description?: string;
    ingredients?: string[];
    instructions?: string[];
    cookTime?: number;
    servings?: number;
    level?: "Easy" | "Intermediate" | "Hard";
    premium?: boolean;
}

export async function createRecipe(overrides: RecipeOverrides = {}) {
    const n = next();
    return Recipe.create({
        name: `Recipe ${n}`,
        description: "A test recipe",
        image: { url: `https://img.test/recipe-${n}.jpg`, public_id: `recipe-${n}` },
        ingredients: ["2 cups rice", "1 onion"],
        instructions: ["Cook the rice", "Serve"],
        cookTime: 30,
        servings: 2,
        level: "Easy",
        premium: false,
        ...overrides,
    });
}

// ---------- comments ----------

export interface CommentOverrides {
    /** Author; created if not given. */
    user?: { _id: Types.ObjectId; username: string };
    /** Recipe commented on; created if not given. */
    recipe?: { _id: Types.ObjectId };
    body?: string;
    rating?: number;
}

export async function createComment({ user, recipe, ...fields }: CommentOverrides = {}) {
    const author = user ?? (await createUser());
    const target = recipe ?? (await createRecipe());

    return Comment.create({
        recipeId: target._id,
        userId: author._id,
        username: author.username,
        body: "Tasty!",
        rating: 5,
        ...fields,
    });
}
