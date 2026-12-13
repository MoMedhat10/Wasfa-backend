import { Types } from "mongoose";
import Comment from "./comment.model";
import Recipe from "@modules/recipes/recipe.model";
import User from "@modules/users/user.model";
import { logActivity } from "@modules/activity/activity.service";
import { HttpError } from "@shared/errors/HttpError";
import { AuthUser } from "@shared/types/auth";
import { assertValid } from "@shared/utils/validation";
import { commentSchema, commentUpdateSchema } from "./comment.validation";
import { CommentData, CommentFilter } from "./comment.types";


/** Add a comment (with a rating) to a recipe. */
export const createComment = async (data: CommentData) => {
    const { recipeId, userId, body, rating } = data;

    if (!Types.ObjectId.isValid(recipeId) || !Types.ObjectId.isValid(userId)) {
        throw new HttpError(400, "Invalid recipe or user ID");
    }

    const recipe = await Recipe.findById(recipeId);
    if (!recipe) {
        throw new HttpError(404, "Recipe not found");
    }

    const user = await User.findById(userId);
    if (!user) {
        throw new HttpError(404, "User not found");
    }

    assertValid(commentSchema, data);

    const comment = await Comment.create({ recipeId, userId, body, username: user.username, rating });

    await logActivity({
        user: userId,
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
export const listComments = async ({ sortBy = "createdAt", sort = "desc" }: CommentFilter) => {
    const sortQuery: any = {};

    if (sortBy === "newest") {
        sortQuery.createdAt = -1;
    } else if (sortBy === "oldest") {
        sortQuery.createdAt = 1;
    } else if (sortBy === "high-rated") {
        sortQuery.rating = -1;
    } else if (sortBy === "low-rated") {
        sortQuery.rating = 1;
    } else {
        sortQuery[sortBy as string] = sort === "asc" ? 1 : -1;
    }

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

    if (requester?._id.toString() !== comment.userId.toString() && !requester!.isAdmin) {
        throw new HttpError(401, "Unauthorized");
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


/** Change a comment's text: only its author may. */
export const updateComment = async (commentId: string, body: string | undefined, requester: AuthUser | undefined) => {
    const user = await User.findById(requester?._id);

    const comment = await Comment.findById(commentId);
    if (!comment) {
        throw new HttpError(404, "Comment not found");
    }

    assertValid(commentUpdateSchema, { body });

    if (requester?._id.toString() !== comment.userId.toString()) {
        throw new HttpError(401, "Unauthorized");
    }

    const updatedComment = await Comment.findByIdAndUpdate(commentId, {
        $set: {
            body
        }
    }, { new: true });


    await logActivity({
        user: requester?._id,
        action: "UPDATED_COMMENT",
        targetId: updatedComment?._id,
        targetModel: "Comment",
        details: {
            message: `User ${user?.username} updated their comment`
        }
    });

    return updatedComment;
};
