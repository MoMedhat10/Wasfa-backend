/**
 * The comment schemas: what a client may send when it posts or edits a review.
 */
import { describe, it, expect, test } from "vitest";
import { commentCreateSchema, commentUpdateSchema } from "@modules/comments/comment.validation";

const RECIPE_ID = "6650f0c2a1b2c3d4e5f60718";

const validComment = () => ({ recipeId: RECIPE_ID, body: "Lovely and easy", rating: 5 });

const messages = (result: { error?: { issues: { message: string }[] } }) => result.error?.issues.map((i) => i.message);

describe("commentCreateSchema", () => {
    it("accepts a valid comment", () => {
        expect(commentCreateSchema.parse(validComment())).toEqual(validComment());
    });

    it("drops a userId sent by the client: the author comes from the token, never the body", () => {
        const result = commentCreateSchema.parse({ ...validComment(), userId: "6650f0c2a1b2c3d4e5f60719" });

        expect(result).not.toHaveProperty("userId");
    });

    it("trims the body", () => {
        expect(commentCreateSchema.parse({ ...validComment(), body: "  Yum!  " }).body).toBe("Yum!");
    });

    it("counts the body's length after trimming, so spaces can't pad a 1-letter review", () => {
        const result = commentCreateSchema.safeParse({ ...validComment(), body: "  a  " });

        expect(messages(result)).toEqual(["Body must be at least 2 characters long"]);
    });

    test.each([[1], [3], [5]])("accepts a rating of %i", (rating) => {
        expect(commentCreateSchema.safeParse({ ...validComment(), rating }).success).toBe(true);
    });

    test.each([
        [0, "Rating must be at least 1"],
        [6, "Rating must be at most 5"],
        [3.5, "Rating must be a whole number"],
    ])("rejects a rating of %s", (rating, message) => {
        expect(messages(commentCreateSchema.safeParse({ ...validComment(), rating }))).toEqual([message]);
    });

    it("rejects a rating sent as text", () => {
        expect(commentCreateSchema.safeParse({ ...validComment(), rating: "5" }).success).toBe(false);
    });

    it("rejects a recipeId that isn't an ObjectId", () => {
        expect(messages(commentCreateSchema.safeParse({ ...validComment(), recipeId: "abc" }))).toEqual(["Invalid ID"]);
    });

    test.each([["recipeId"], ["body"], ["rating"]])("requires %s", (field) => {
        const comment: Record<string, unknown> = validComment();
        delete comment[field];

        expect(commentCreateSchema.safeParse(comment).success).toBe(false);
    });
});

describe("commentUpdateSchema", () => {
    it("accepts a new body, trimmed", () => {
        expect(commentUpdateSchema.parse({ body: "  Even better  " })).toEqual({ body: "Even better" });
    });

    it("refuses an edit that changes nothing", () => {
        expect(messages(commentUpdateSchema.safeParse({}))).toEqual(["Change the text or the rating"]);
    });

    it("accepts a new rating alone, or with new text", () => {
        expect(commentUpdateSchema.parse({ rating: 3 })).toEqual({ rating: 3 });
        expect(commentUpdateSchema.parse({ body: "Edited", rating: 4 })).toEqual({ body: "Edited", rating: 4 });
    });

    test.each([
        [0, "Rating must be at least 1"],
        [6, "Rating must be at most 5"],
        [3.5, "Rating must be a whole number"],
    ])("rejects a rating of %s in an edit", (rating, message) => {
        expect(messages(commentUpdateSchema.safeParse({ rating }))).toEqual([message]);
    });

    it("checks the trimmed length", () => {
        expect(commentUpdateSchema.safeParse({ body: " a " }).success).toBe(false);
    });

    it("ignores an author in an edit", () => {
        expect(commentUpdateSchema.parse({ body: "Edited", userId: RECIPE_ID })).toEqual({ body: "Edited" });
    });
});
