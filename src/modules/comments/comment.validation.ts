import { z } from "zod";
import { objectId } from "@shared/utils/validation";


const commentBody = z.string().min(2, "Body must be at least 2 characters long").trim();


export const commentCreateSchema = z.object({
  recipeId: objectId,
  userId: objectId,
  body: commentBody,
  rating : z.number().min(1, "Rating must be at least 1").max(5, "Rating must be at most 5")
});


/** Only the text of a comment can be edited. */
export const commentUpdateSchema = z.object({
  body: commentBody.optional(),
});


export type CommentCreateInput = z.infer<typeof commentCreateSchema>;
export type CommentUpdateInput = z.infer<typeof commentUpdateSchema>;
