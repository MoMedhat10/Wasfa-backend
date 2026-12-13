import { CookieOptions, Request, Response } from "express"
import asyncHandler from "express-async-handler";
import * as authService from "./auth.service";
import { LoginInput, RegisterInput } from "./auth.validation";

// Shared by res.cookie and res.clearCookie so the cookie is always set and cleared with the same attributes.
// The frontend reaches the API through a same-origin /api proxy, so "strict" is safe in production.
const refreshCookieOptions: CookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
    path: "/",
};
const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60 * 1000; // matches refresh token expiresIn: "30d"



/**
 * @desc    Register new user
 * @route   /api/auth/register
 * @method  POST
 * @access  public
 */
export const registerUser = asyncHandler(async (req: Request<{}, {}, RegisterInput>, res: Response) => {
    await authService.register(req.body);
    res.status(201).json({ message: "User registered successfully" })
})



/**
 * @desc     Login user
 * @route   /api/auth/login
 * @method  POST
 * @access  public
 */
export const loginUser = asyncHandler(async (req: Request<{}, {}, LoginInput>, res: Response) => {
    const { user, accessToken, refreshToken } = await authService.login(req.body);

    res.cookie("refreshToken", refreshToken, {
        ...refreshCookieOptions,
        maxAge: REFRESH_COOKIE_MAX_AGE,
    })

    res.status(200).json({
        message: `Welcome back ${user.username}!`,
        token: accessToken,
        isAdmin: user.isAdmin,
        isBanned: user.isBanned
    })
})



/**
 * @desc     refresh access token
 * @route   /api/auth/refresh-token
 * @method  POST
 * @access  private
 */
export const refreshToken = asyncHandler(async (req: Request, res: Response) => {
    const refreshToken = req.cookies.refreshToken;

    if (!refreshToken) {
        res.status(401).json({ message: "No refresh token provided!" });
        return
    }

    const newAccessToken = await authService.refreshAccessToken(refreshToken);

    res.status(200).json({
        message: "Token refreshed successfully",
        token: newAccessToken
    })
})



/**
 * @desc     logout
 * @route   /api/auth/logout
 * @method  POST
 * @access  public
 */
export const logoutUser = asyncHandler(async (req: Request, res: Response) => {
    const refreshToken = req.cookies.refreshToken;

    if (!refreshToken) {
        res.status(401).json({ message: "No refresh token provided!" });
        return
    }

    res.clearCookie("refreshToken", refreshCookieOptions);

    res.status(200).json({ message: "Logged out successfully" });
})



/**
 * @desc     verify user
 * @route   /api/auth/users/:userId/verify/:token
 * @method  GET
 * @access  public
 */
export const verifyUser = asyncHandler(async (req: Request<{ userId: string, token: string }>, res: Response) => {
    await authService.verifyEmail(req.params.userId, req.params.token);
    res.status(200).json({ message: "User verified successfully!" });
})



/**
 * @desc     resend verification email
 * @route   /api/auth/users/:userId/resend-verification-token
 * @method  POST
 * @access  public
 */
export const resendVerificationToken = asyncHandler(async (req: Request<{ userId: string }>, res: Response) => {
    await authService.resendVerification(req.params.userId);
    res.status(200).json({ message: "Verification email sent successfully!" });
})
