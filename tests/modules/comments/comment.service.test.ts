/**
 * The comment service, against a real (in-memory) database.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import { Types } from "mongoose";
import Comment from "@modules/comments/comment.model";
import Activity from "@modules/activity/activity.model";
import * as comments from "@modules/comments/comment.service";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createComment, createRecipe, createSubscription, createUser } from "../../helpers/factories";

useTestDb();

async function errorFrom(fn: () => Promise<unknown>): Promise<HttpError> {
    try {
        await fn();
    } catch (error) {
        if (error instanceof HttpError) return error;
        throw error;
    }
    throw new Error("expected an HttpError to be thrown");
}

const asRequester = (user: { _id: Types.ObjectId; isAdmin?: boolean }) => ({
    _id: user._id.toString(),
    isAdmin: user.isAdmin ?? false,
});

const unknownId = () => new Types.ObjectId().toString();

// ---------------------------------------------------------------------------

describe("createComment", () => {
    const review = (recipe: { _id: Types.ObjectId }, fields = {}) => ({
        recipeId: recipe._id.toString(),
        body: "Lovely",
        rating: 4,
        ...fields,
    });

    it("stores the comment under the logged-in user, with their username", async () => {
        const user = await createUser({ username: "mona" });
        const recipe = await createRecipe();

        const comment = await comments.createComment(review(recipe), asRequester(user));

        expect(comment).toMatchObject({ body: "Lovely", rating: 4, username: "mona" });
        expect(comment.userId.toString()).toBe(user._id.toString());
        expect(comment.recipeId.toString()).toBe(recipe._id.toString());
    });

    it("can't be made to post as someone else", async () => {
        const attacker = await createUser();
        const victim = await createUser();
        const recipe = await createRecipe();

        // A userId in the data (what an old client, or an attacker, might send) is ignored.
        const comment = await comments.createComment(
            { ...review(recipe), userId: victim._id.toString() } as never,
            asRequester(attacker),
        );

        expect(comment.userId.toString()).toBe(attacker._id.toString());
        expect(await Comment.countDocuments({ userId: victim._id })).toBe(0);
    });

    it("logs the activity against the author", async () => {
        const user = await createUser();
        const recipe = await createRecipe({ name: "Koshari" });

        const comment = await comments.createComment(review(recipe), asRequester(user));

        const activity = await Activity.findOne({ action: "CREATED_COMMENT" });
        expect(activity?.user.toString()).toBe(user._id.toString());
        expect(activity?.targetId?.toString()).toBe(comment._id.toString());
        expect(activity?.details?.message).toContain("Koshari");
    });

    it("refuses a review of a premium recipe from someone who can't open it (403)", async () => {
        const user = await createUser();
        const recipe = await createRecipe({ premium: true });

        const error = await errorFrom(() => comments.createComment(review(recipe), asRequester(user)));

        expect(error.status).toBe(403);
        expect(await Comment.countDocuments()).toBe(0);
    });

    it("refuses it after the subscription was cancelled too", async () => {
        const user = await createUser();
        await createSubscription({ user, status: "canceled" });
        const recipe = await createRecipe({ premium: true });

        expect((await errorFrom(() => comments.createComment(review(recipe), asRequester(user)))).status).toBe(403);
    });

    it("lets a subscriber and an admin review a premium recipe", async () => {
        const subscriber = await createUser({ plan: "BASIC" });
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe({ premium: true });

        await comments.createComment(review(recipe), asRequester(subscriber));
        await comments.createComment(review(recipe), asRequester(admin));

        expect(await Comment.countDocuments({ recipeId: recipe._id })).toBe(2);
    });

    it("gives 404 for an unknown recipe", async () => {
        const user = await createUser();

        const error = await errorFrom(() =>
            comments.createComment({ recipeId: unknownId(), body: "Lovely", rating: 4 }, asRequester(user)),
        );

        expect(error.status).toBe(404);
        expect(error.message).toBe("Recipe not found");
    });

    it("gives 404 when the user behind the token no longer exists", async () => {
        const recipe = await createRecipe();

        const error = await errorFrom(() =>
            comments.createComment(review(recipe), { _id: unknownId(), isAdmin: false }),
        );

        expect(error.status).toBe(404);
        expect(error.message).toBe("User not found");
    });
});

// ---------------------------------------------------------------------------

describe("listComments", () => {
    /** Three comments with different ratings, created a moment apart (newest last). */
    async function threeComments() {
        const recipe = await createRecipe();
        const first = await createComment({ recipe, rating: 3, body: "First" });
        const second = await createComment({ recipe, rating: 5, body: "Second" });
        const third = await createComment({ recipe, rating: 1, body: "Third" });
        // Spread the timestamps, so the date sorts don't depend on the clock's resolution.
        const base = Date.now();
        await Comment.collection.updateOne({ _id: first._id }, { $set: { createdAt: new Date(base - 3000) } });
        await Comment.collection.updateOne({ _id: second._id }, { $set: { createdAt: new Date(base - 2000) } });
        await Comment.collection.updateOne({ _id: third._id }, { $set: { createdAt: new Date(base - 1000) } });
    }

    const bodies = (list: { body: string }[]) => list.map((c) => c.body);

    it.each([
        ["newest", ["Third", "Second", "First"]],
        ["oldest", ["First", "Second", "Third"]],
        ["high-rated", ["Second", "First", "Third"]],
        ["low-rated", ["Third", "First", "Second"]],
    ])("sorts by %s", async (sortBy, expected) => {
        await threeComments();

        expect(bodies(await comments.listComments({ sortBy }))).toEqual(expected);
    });

    it("shows the newest first by default", async () => {
        await threeComments();

        expect(bodies(await comments.listComments({}))).toEqual(["Third", "Second", "First"]);
    });

    it("falls back to newest first for a sort it doesn't know", async () => {
        await threeComments();

        expect(bodies(await comments.listComments({ sortBy: "username", sort: "asc" }))).toEqual(["Third", "Second", "First"]);
    });

    it("includes each comment's author (without secrets) and recipe", async () => {
        const user = await createUser({ username: "mona" });
        const recipe = await createRecipe({ name: "Koshari" });
        await createComment({ user, recipe });

        const [comment] = JSON.parse(JSON.stringify(await comments.listComments({})));

        expect(comment.user.username).toBe("mona");
        expect(comment.user).not.toHaveProperty("password");
        expect(comment.recipe.name).toBe("Koshari");
    });
});

// ---------------------------------------------------------------------------

describe("deleteComment", () => {
    it("lets the author delete their comment", async () => {
        const user = await createUser();
        const comment = await createComment({ user });

        await comments.deleteComment(comment._id.toString(), asRequester(user));

        expect(await Comment.findById(comment._id)).toBeNull();
    });

    it("lets an admin delete anyone's comment, and logs it as the admin", async () => {
        const admin = await createUser({ isAdmin: true });
        const comment = await createComment();

        await comments.deleteComment(comment._id.toString(), asRequester(admin));

        expect(await Comment.findById(comment._id)).toBeNull();
        const activity = await Activity.findOne({ action: "DELETED_COMMENT" });
        expect(activity?.user.toString()).toBe(admin._id.toString());
        expect(activity?.details?.message).toContain("by Admin");
    });

    it("refuses anyone else with 403, and keeps the comment", async () => {
        const stranger = await createUser();
        const comment = await createComment();

        const error = await errorFrom(() => comments.deleteComment(comment._id.toString(), asRequester(stranger)));

        expect(error.status).toBe(403);
        expect(await Comment.findById(comment._id)).not.toBeNull();
    });

    it("gives 404 for a comment that doesn't exist", async () => {
        const user = await createUser();

        expect((await errorFrom(() => comments.deleteComment(unknownId(), asRequester(user)))).status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("updateComment", () => {
    it("lets the author change the text, and keeps the rating", async () => {
        const user = await createUser();
        const comment = await createComment({ user, body: "Old", rating: 4 });

        const updated = await comments.updateComment(comment._id.toString(), { body: "New" }, asRequester(user));

        expect(updated).toMatchObject({ body: "New", rating: 4 });
    });

    it("logs the activity against the author", async () => {
        const user = await createUser({ username: "mona" });
        const comment = await createComment({ user });

        await comments.updateComment(comment._id.toString(), { body: "New" }, asRequester(user));

        const activity = await Activity.findOne({ action: "UPDATED_COMMENT" });
        expect(activity?.user.toString()).toBe(user._id.toString());
        expect(activity?.details?.message).toBe("User mona updated their comment");
    });

    it("lets the author change only the rating, and keeps the text", async () => {
        const user = await createUser();
        const comment = await createComment({ user, body: "Old", rating: 2 });

        const updated = await comments.updateComment(comment._id.toString(), { rating: 5 }, asRequester(user));

        expect(updated).toMatchObject({ body: "Old", rating: 5 });
    });

    it("logs a changed rating", async () => {
        const user = await createUser({ username: "mona" });
        const comment = await createComment({ user, rating: 2 });

        await comments.updateComment(comment._id.toString(), { body: "Better second time", rating: 4 }, asRequester(user));

        const activity = await Activity.findOne({ action: "UPDATED_COMMENT" });
        expect(activity?.details?.message).toBe("User mona updated their comment and changed their rating to 4★");
    });

    it("refuses a stranger's new rating with 403", async () => {
        const stranger = await createUser();
        const comment = await createComment({ rating: 5 });

        const error = await errorFrom(() => comments.updateComment(comment._id.toString(), { rating: 1 }, asRequester(stranger)));

        expect(error.status).toBe(403);
        expect((await Comment.findById(comment._id))?.rating).toBe(5);
    });

    it("refuses anyone else with 403", async () => {
        const stranger = await createUser();
        const comment = await createComment({ body: "Original" });

        const error = await errorFrom(() => comments.updateComment(comment._id.toString(), { body: "Hacked" }, asRequester(stranger)));

        expect(error.status).toBe(403);
        expect((await Comment.findById(comment._id))?.body).toBe("Original");
    });

    it("refuses even an admin: nobody puts words in another user's mouth", async () => {
        const admin = await createUser({ isAdmin: true });
        const comment = await createComment({ body: "Original" });

        const error = await errorFrom(() => comments.updateComment(comment._id.toString(), { body: "Edited" }, asRequester(admin)));

        expect(error.status).toBe(403);
    });

    it("gives 404 for a comment that doesn't exist", async () => {
        const user = await createUser();

        expect((await errorFrom(() => comments.updateComment(unknownId(), { body: "New" }, asRequester(user)))).status).toBe(404);
    });
});
