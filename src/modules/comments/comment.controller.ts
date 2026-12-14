import { Request, Response } from "express"
import * as commentService from "./comment.service";
import { CommentFilter } from "./comment.types";
import { CommentCreateInput, CommentUpdateInput } from "./comment.validation";



/**
 * @desc    create new Comment
 * @route   /api/comments
 * @method  POST
 * @access  private (logged in users)
 */
export const createComment = async (req: Request<{}, {}, CommentCreateInput>, res: Response) => {
    const result = await commentService.createComment(req.body, req.user);
    res.status(201).json(result);
}



/**
 * @desc    get all comments
 * @route   /api/comments
 * @method  GET
 * @access  private (admin only)
 */
export const getAllComments = async (req: Request<{}, {}, {}, CommentFilter>, res: Response) => {
    const result = await commentService.listComments(req.query);
    res.status(200).json(result);
}



/**
 * @desc    delete comment
 * @route   /api/comments/:id
 * @method  DELETE
 * @access  private (admin and logged in users)
 */
export const deleteComment = async (req: Request<{ id: string }>, res: Response) => {
    await commentService.deleteComment(req.params.id, req.user);
    res.status(200).json({ message: "Comment deleted successfully" });
}



/**
 * @desc    update comment
 * @route   /api/comments/:id
 * @method  PUT
 * @access  private (logged in users)
 */
export const updateComment = async (req: Request<{ id: string }, {}, CommentUpdateInput>, res: Response) => {
    const result = await commentService.updateComment(req.params.id, req.body.body, req.user);
    res.status(200).json(result);
}
