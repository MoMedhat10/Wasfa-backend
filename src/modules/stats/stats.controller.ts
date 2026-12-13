import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import User from "@modules/users/user.model";
import Recipe from "@modules/recipes/recipe.model";
import Comment from "@modules/comments/comment.model";
import Subscription from "@modules/billing/subscription.model";

/**
 * @desc    Get dashboard stats (users, recipes, comments)
 * @route   GET /api/stats
 * @access  private (Admin only)
 */
export const getDashboardStats = asyncHandler(async (req: Request, res: Response) => {
    const usersCount = await User.countDocuments();
    const recipesCount = await Recipe.countDocuments();
    const commentsCount = await Comment.countDocuments();
    const subscriptionsCount = await Subscription.countDocuments({
        status: "active",
    });

    res.status(200).json({
        usersCount,
        recipesCount,
        commentsCount,
        subscriptionsCount
    });
});
