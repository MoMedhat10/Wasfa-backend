import { z } from "zod";


export const commentSchema = z.object({
  body: z.string().min(2, "Body must be at least 2 characters long").trim(),
  rating : z.number().min(1, "Rating must be at least 1").max(5, "Rating must be at most 5")
});


export const commentUpdateSchema = commentSchema.partial();
