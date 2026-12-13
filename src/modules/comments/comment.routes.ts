import express from "express";
import validateObjectIds from "@shared/middlewares/validateObjectId";
import { createComment, deleteComment, getAllComments, updateComment } from "./comment.controller";
import { adminRoute, protectedRoute } from "@shared/middlewares/auth.middleware";
import { validateBody } from "@shared/middlewares/validate.middleware";
import { commentCreateSchema, commentUpdateSchema } from "./comment.validation";
const router = express.Router();




router.route("/")
    .post( protectedRoute , validateBody(commentCreateSchema), createComment)
    .get(adminRoute , getAllComments)



router.route("/:id")
    .delete(validateObjectIds , protectedRoute , deleteComment)
    .put(validateObjectIds , protectedRoute , validateBody(commentUpdateSchema), updateComment)


export default router