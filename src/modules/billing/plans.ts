import Subscription from "./subscription.model";
import User from "@modules/users/user.model";
import { AuthUser } from "@shared/types/auth";
import { HttpError } from "@shared/errors/HttpError";


export type Plan = "FREE" | "BASIC" | "PRO";

export type Searcher = Plan | "GUEST";

/** Ingredient searches allowed per day (Cairo time); admins have no limit. */
export const SEARCH_LIMITS: Record<Searcher, number> = { GUEST: 3, FREE: 10, BASIC: 30, PRO: 60 };

/** Subscription states that still hold a plan; a new checkout would create a second subscription. */
export const LIVE_STATUSES = ["active", "trialing", "past_due"];

/** Stripe price behind each paid plan. */
export const PLAN_PRICES: Record<string, string | undefined> = {
    BASIC: process.env.STRIPE_BASIC_PLAN_PRICE_ID,
    PRO: process.env.STRIPE_PRO_PLAN_PRICE_ID,
};


/** The plan a user is on: their active subscription's price decides it. */
export const getUserPlan = async (userId: string): Promise<Plan> => {
    const user = await User.findById(userId);
    if (!user) {
        throw new HttpError(404, "User not found");
    }

    const subscription = await Subscription.findById(user.subscription);
    if (!subscription) {
        return "FREE";
    }

    if (subscription?.status === "active") {
        if (subscription.stripePriceId === process.env.STRIPE_BASIC_PLAN_PRICE_ID) {
            return "BASIC";
        }
        else if (subscription.stripePriceId === process.env.STRIPE_PRO_PLAN_PRICE_ID) {
            return "PRO";
        }
    }

    return "FREE";
}


/** Admins, and members whose subscription is active (the same rule the recipe page applies), see premium recipes in full. */
export async function canOpenPremium(user: AuthUser | undefined): Promise<boolean> {
    if (!user) return false;
    if (user.isAdmin) return true;
    const found = await User.findById(user._id).select("subscription").populate<{ subscription: { status: string } | null }>("subscription", "status");
    return found?.subscription?.status === "active";
}


/** The user's current subscription document (with only the given fields), or null. */
export const getCurrentSubscription = async (userId: string | undefined, fields: string) => {
    const user = await User.findById(userId).select("subscription");
    return user?.subscription ? Subscription.findById(user.subscription).select(fields) : null;
};
