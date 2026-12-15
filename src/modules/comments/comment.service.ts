import Comment from "./comment.model";
import Recipe from "@modules/recipes/recipe.model";
import User from "@modules/users/user.model";
import { logActivity } from "@modules/activity/activity.service";
import { HttpError } from "@shared/errors/HttpError";
import { AuthUser } from "@shared/types/auth";
import { canOpenPremium } from "@modules/billing/plans";
import { CommentCreateInput, CommentUpdateInput } from "./comment.validation";
import { CommentFilter } from "./comment.types";


/** Admin table sorts → MongoDB sort. A tie-break on _id keeps the order stable. */
const COMMENT_SORTS: Record<string, Record<string, 1 | -1>> = {
    "newest": { createdAt: -1, _id: -1 },
    "oldest": { createdAt: 1, _id: 1 },
    "high-rated": { rating: -1, createdAt: -1, _id: -1 },
    "low-rated": { rating: 1, createdAt: -1, _id: -1 },
};



/**
 * Add a comment (with a rating) to a recipe, as the logged-in user. Input is checked by
 * commentCreateSchema on the route. Only someone who can open a recipe may review it.
 */
export const createComment = async (data: CommentCreateInput, requester: AuthUser | undefined) => {
    const { recipeId, body, rating } = data;

    const recipe = await Recipe.findById(recipeId);
    if (!recipe) {
        throw new HttpError(404, "Recipe not found");
    }

    const user = await User.findById(requester?._id);
    if (!user) {
        throw new HttpError(404, "User not found");
    }

    if (recipe.premium && !(await canOpenPremium(requester))) {
        throw new HttpError(403, "Subscribe to review premium recipes");
    }

    const comment = await Comment.create({ recipeId, userId: user._id, body, username: user.username, rating });

    await logActivity({
        user: user._id,
        action: "CREATED_COMMENT",
        targetId: comment._id,
        targetModel: "Comment",
        details: {
            message: `User ${user.username} commented on recipe: ${recipe.name}`
        }
    });

    return comment;
};




/** Every comment, with its author and recipe, for the admin table. */
export const listComments = async ({ sortBy }: CommentFilter) => {
    const sortQuery = (typeof sortBy === "string" && COMMENT_SORTS[sortBy]) || COMMENT_SORTS.newest;

    return Comment.find()
        .sort(sortQuery)
        .populate("userId", ["-password", "-isAdmin", "-isVerified", "-createdAt", "-updatedAt", "-__v"])
        .populate("recipeId", ["image", "premium", "_id", "name"]);
};


/** Delete a comment: its author or an admin may. */
export const deleteComment = async (commentId: string, requester: AuthUser | undefined) => {
    const comment = await Comment.findById(commentId);
    if (!comment) {
        throw new HttpError(404, "Comment not found");
    }

    // 403, not 401: the requester is logged in, just not allowed.
    if (requester?._id.toString() !== comment.userId.toString() && !requester?.isAdmin) {
        throw new HttpError(403, "Access denied");
    }

    await Comment.findByIdAndDelete(commentId);

    const recipe = await Recipe.findById(comment.recipeId);

    await logActivity({
        user: requester?._id,
        action: "DELETED_COMMENT",
        targetId: comment._id,
        targetModel: "Comment",
        details: {
            message: `Comment by ${comment.username} on recipe ${recipe?.name || 'Unknown'} was deleted by ${requester?.isAdmin ? 'Admin' : 'User'}`
        }
    });
};


/** Change a comment's text, rating or both: only its author may. */
export const updateComment = async (commentId: string, changes: CommentUpdateInput, requester: AuthUser | undefined) => {
    const user = await User.findById(requester?._id);

    const comment = await Comment.findById(commentId);
    if (!comment) {
        throw new HttpError(404, "Comment not found");
    }

    // Not even an admin: they may delete a comment, but not change what someone wrote.
    if (requester?._id.toString() !== comment.userId.toString()) {
        throw new HttpError(403, "Access denied");
    }

    const { body, rating } = changes;
    const updatedComment = await Comment.findByIdAndUpdate(commentId, {
        $set: {
            ...(body !== undefined && { body }),
            ...(rating !== undefined && { rating }),
        }
    }, { new: true });


    await logActivity({
        user: requester?._id,
        action: "UPDATED_COMMENT",
        targetId: updatedComment?._id,
        targetModel: "Comment",
        details: {
            message: rating !== undefined && rating !== comment.rating
                ? `User ${user?.username} updated their comment and changed their rating to ${rating}★`
                : `User ${user?.username} updated their comment`
        }
    });

    return updatedComment;
};
