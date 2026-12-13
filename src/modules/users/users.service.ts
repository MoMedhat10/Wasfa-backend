import User from "./user.model";
import { logActivity } from "@modules/activity/activity.service";
import { HttpError } from "@shared/errors/HttpError";
import { AuthUser } from "@shared/types/auth";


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

    if (user._id.toString() !== requester?._id.toString()) {
        throw new HttpError(401, 'Unauthorized');
    }

    return user;
};


/** Delete a user account (admins only). */
export const deleteUser = async (userId: string, requester: AuthUser | undefined) => {
    const user = await User.findById(userId);
    if (!user) {
        throw new HttpError(404, 'User not found');
    }

    if (!requester || !requester.isAdmin ) {
        throw new HttpError(401, 'Unauthorized');
    }

    await User.findByIdAndDelete(userId);

    await logActivity({
        user: userId,
        action: "DELETED_ACCOUNT",
        targetId: userId,
        targetModel: "User",
        details: {
            message: `User ${user.username} deleted their account`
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

    if (search) {
        query.username = { $regex: search, $options: "i" };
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
