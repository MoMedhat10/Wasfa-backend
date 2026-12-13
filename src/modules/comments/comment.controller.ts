import { Request, Response } from "express"
import asyncHandler from "express-async-handler";
import * as commentService from "./comment.service";
import { CommentFilter } from "./comment.types";
import { CommentCreateInput, CommentUpdateInput } from "./comment.validation";



/**
 * @desc    create new Comment
 * @route   /api/comments
 * @method  POST
 * @access  private (logged in users)
 */
export const createComment = asyncHandler(async (req: Request<{}, {}, CommentCreateInput>, res: Response) => {
    res.status(201).json(await commentService.createComment(req.body));
})



/**
 * @desc    get all comments
 * @route   /api/comments
 * @method  GET
 * @access  private (admin only)
 */
export const getAllComments = asyncHandler(async (req: Request<{}, {}, {}, CommentFilter>, res: Response) => {
    res.status(200).json(await commentService.listComments(req.query));
})



/**
 * @desc    delete comment
 * @route   /api/comments/:id
 * @method  DELETE
 * @access  private (admin and logged in users)
 */
export const deleteComment = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    await commentService.deleteComment(req.params.id, req.user);
    res.status(200).json({ message: "Comment deleted successfully" });
})



/**
 * @desc    update comment
 * @route   /api/comments/:id
 * @method  PUT
 * @access  private (logged in users)
 */
export const updateComment = asyncHandler(async (req: Request<{ id: string }, {}, CommentUpdateInput>, res: Response) => {
    res.status(200).json(await commentService.updateComment(req.params.id, req.body.body, req.user));
})
