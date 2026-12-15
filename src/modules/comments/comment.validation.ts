import { z } from "zod";
import { objectId } from "@shared/utils/validation";


// trim() first: Zod runs these in order, so the length is checked on the trimmed text.
const commentBody = z.string().trim().min(2, "Body must be at least 2 characters long");

const commentRating = z.number()
  .int("Rating must be a whole number")
  .min(1, "Rating must be at least 1")
  .max(5, "Rating must be at most 5");


/** The author is the logged-in user (from the token), so there is no userId here: one sent is dropped. */
export const commentCreateSchema = z.object({
  recipeId: objectId,
  body: commentBody,
  rating: commentRating,
});


/** The text and the rating can be edited, either or both; the author can't. */
export const commentUpdateSchema = z.object({
  body: commentBody.optional(),
  rating: commentRating.optional(),
}).refine(c => c.body !== undefined || c.rating !== undefined, { message: "Change the text or the rating" });


export type CommentCreateInput = z.infer<typeof commentCreateSchema>;
export type CommentUpdateInput = z.infer<typeof commentUpdateSchema>;
