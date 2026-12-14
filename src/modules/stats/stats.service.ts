import User from "@modules/users/user.model";
import Recipe from "@modules/recipes/recipe.model";
import Comment from "@modules/comments/comment.model";
import Subscription from "@modules/billing/subscription.model";


/** Totals for the admin dashboard. */
export const getDashboardCounts = async () => {
    const [usersCount, recipesCount, commentsCount, subscriptionsCount] = await Promise.all([
        User.countDocuments(),
        Recipe.countDocuments(),
        Comment.countDocuments(),
        Subscription.countDocuments({ status: "active" }),
    ]);

    return {
        usersCount,
        recipesCount,
        commentsCount,
        subscriptionsCount
    };
};
