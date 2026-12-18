import User from "./user.model";
import Comment from "@modules/comments/comment.model";
import Subscription from "@modules/billing/subscription.model";
import VerificationToken from "@modules/verification/verificationToken.model";
import ShoppingList from "@modules/shopping/shoppingList.model";
import { stripe } from "@modules/billing/stripe.client";
import { LIVE_STATUSES } from "@modules/billing/plans";
import { logActivity } from "@modules/activity/activity.service";
import { HttpError } from "@shared/errors/HttpError";
import { AuthUser } from "@shared/types/auth";
import { containsText } from "@shared/utils/query";


const SUBSCRIPTION_FIELDS = "user stripeSubscriptionId stripePriceId status currentPeriodStart currentPeriodEnd cancelAtPeriodEnd";


/** A user's own profile, with their comments, favourite recipes and subscription. Only the owner may read it. */
export const getProfile = async (userId: string, requester: AuthUser | undefined) => {
    const user = await User.findById(userId).select("-password -isAdmin -isVerified  -updatedAt -__v")
        .populate({
            path: "comments",
            options: { sort: { createdAt: -1 } },
            populate: { path: "recipeId", select: "name" },
        })
        // Each comment's rating only, so the cards can show the recipe's average.
        // recipeId must be selected for the virtual populate to match.
        .populate({ path: "favoriteRecipes", populate: { path: "comments", select: "rating recipeId" } })
        .populate("subscription" , SUBSCRIPTION_FIELDS)


    if (!user) {
        throw new HttpError(404, 'User not found');
    }

    // 403, not 401: the requester is logged in, just not allowed. A 401 would make the
    // frontend refresh its token and retry for nothing.
    if (user._id.toString() !== requester?._id.toString()) {
        throw new HttpError(403, 'Access denied');
    }

    return user;
};


/**
 * Cancel the user's subscriptions that Stripe still bills. Throws if Stripe can't, so the
 * caller stops before deleting an account that would keep being charged.
 */
const cancelLiveSubscriptions = async (userId: string) => {
    const live = await Subscription.find({ user: userId, status: { $in: LIVE_STATUSES } });

    for (const subscription of live) {
        try {
            await stripe.subscriptions.cancel(subscription.stripeSubscriptionId);
        } catch (error) {
            // Stripe no longer has it, so there's nothing left to bill.
            if ((error as { code?: string }).code === "resource_missing") continue;
            throw error;
        }
    }
};


/**
 * Delete a user account and everything that belongs only to them (admins only).
 * Admins can't be deleted, not even by themselves.
 */
export const deleteUser = async (userId: string, requester: AuthUser | undefined) => {
    if (!requester?.isAdmin) {
        throw new HttpError(403, 'Access denied');
    }

    const user = await User.findById(userId);
    if (!user) {
        throw new HttpError(404, 'User not found');
    }

    if (user.isAdmin) {
        throw new HttpError(403, 'Cannot delete an admin');
    }

    // First, while everything can still be kept if it fails.
    await cancelLiveSubscriptions(userId);

    await Promise.all([
        Comment.deleteMany({ userId }),
        Subscription.deleteMany({ user: userId }),
        VerificationToken.deleteMany({ userId }),
        ShoppingList.deleteMany({ user: userId }),
    ]);
    await User.findByIdAndDelete(userId);

    await logActivity({
        user: requester._id,
        action: "DELETED_ACCOUNT",
        targetId: userId,
        targetModel: "User",
        details: {
            message: `Admin deleted user ${user.username}`
        }
    });
};


export interface UserListFilter {
    search?: unknown;
    role?: unknown;
    status?: unknown;
    page: number;
    limit: number;
}

/** Users for the admin table, filtered by name, role and status. */
export const listUsers = async ({ search, role, status, page, limit }: UserListFilter) => {
    const skip = (page - 1) * limit;

    const query: any = {};

    const username = containsText(search);
    if (username) {
        query.username = username;
    }

    if (role === "admin") {
        query.isAdmin = true;
    } else if (role === "user") {
        query.isAdmin = false;
    }

    if (status === "banned") {
        query.isBanned = true;
    } else if (status === "active") {
        query.isBanned = false;
    } else if (status === "verified") {
        query.isVerified = true;
    } else if (status === "unverified") {
        query.isVerified = false;
    }

    
    const users = await User.find(query)
        .select("-password -favoriteRecipes -updatedAt -__v")
        .skip(skip)
        .limit(limit)
        .populate("subscription" , SUBSCRIPTION_FIELDS) 

    const total = await User.countDocuments(query);

    return {
        users,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
    };
};


/** Ban a user, or lift their ban. Admins can't be banned. */
export const toggleBan = async (userId: string, adminId: string | undefined) => {
    const user = await User.findById(userId);

    if (!user) {
        throw new HttpError(404, "User not found");
    }

    if (user.isAdmin) {
        throw new HttpError(403, "Cannot ban an admin");
    }

    user.isBanned = !user.isBanned;
    await user.save();

    await logActivity({
        user: adminId,
        action: user.isBanned ? "BANNED_USER" : "UNBANNED_USER",
        targetId: user._id,
        targetModel: "User",
        details: {
            message: `Admin ${user.isBanned ? "banned" : "unbanned"} user ${user.username}`
        }
    });

    return user.isBanned;
};
