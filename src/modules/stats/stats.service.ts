import User from "@modules/users/user.model";
import Recipe from "@modules/recipes/recipe.model";
import Comment from "@modules/comments/comment.model";
import Subscription from "@modules/billing/subscription.model";


/** Totals for the admin dashboard. */
export const getDashboardCounts = async () => {
    const usersCount = await User.countDocuments();
    const recipesCount = await Recipe.countDocuments();
    const commentsCount = await Comment.countDocuments();
    const subscriptionsCount = await Subscription.countDocuments({
        status: "active",
    });

    return {
        usersCount,
        recipesCount,
        commentsCount,
        subscriptionsCount
    };
};
