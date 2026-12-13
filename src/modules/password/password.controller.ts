import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import * as passwordService from "./password.service";
import { EmailInput, NewPasswordInput } from "./password.validation";



/**
 * @desc      sent reset password link
 * @route   /api/password/reset-link
 * @method  POST
 * @access  public
 */
export const sentResetPasswordLink = asyncHandler(async (req: Request<{}, {}, EmailInput>, res: Response) => {
    await passwordService.sendResetLink(req.body);
    res.status(200).json({ message: "Reset password link sent successfully!" });
})



/**
 * @desc     Get reset password link
 * @route   /api/password/reset-password/:userId/:token
 * @method  GET
 * @access  public
 */
export const getResetPasswordLink = asyncHandler(async (req: Request<{ userId: string, token: string }>, res: Response) => {
    await passwordService.checkResetLink(req.params.userId, req.params.token);
    res.status(200).json({ message: "Link is valid!" });
})



/**
 * @desc      Reset password 
 * @route     /api/password/reset-password/:userId/:token
 * @method    POST
 * @access    public
 */
export const resetPassword = asyncHandler(async (req: Request<{ userId: string, token: string }, {}, NewPasswordInput>, res: Response) => {
    await passwordService.resetPassword(req.params.userId, req.params.token, req.body);
    res.status(200).json({ message: "Password reset successfully!" });
})
