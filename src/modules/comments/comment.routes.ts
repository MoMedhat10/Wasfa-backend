import express from "express";
import validateObjectIds from "@shared/middlewares/validateObjectId";
import { createComment, deleteComment, getAllComments, updateComment } from "./comment.controller";
import { adminRoute, protectedRoute } from "@shared/middlewares/auth.middleware";
const router = express.Router();




router.route("/")
    .post( protectedRoute ,createComment)
    .get(adminRoute , getAllComments)



router.route("/:id")
    .delete(validateObjectIds , protectedRoute , deleteComment)
    .put(validateObjectIds , protectedRoute , updateComment)


export default router