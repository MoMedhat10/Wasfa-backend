import { CookieOptions, Request, Response } from "express"
import * as authService from "./auth.service";
import { GoogleLoginInput, LoginInput, RegisterInput } from "./auth.validation";


const refreshCookieOptions = (): CookieOptions => {
    const isProduction = process.env.NODE_ENV === "production";
    return {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? "strict" : "lax",
        path: "/",
    };
};
const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60 * 1000; 

const setRefreshCookie = (res: Response, refreshToken: string) => {
    res.cookie("refreshToken", refreshToken, {
        ...refreshCookieOptions(),
        maxAge: REFRESH_COOKIE_MAX_AGE,
    });
};



/**
 * @desc    Register new user
 * @route   /api/auth/register
 * @method  POST
 * @access  public
 */
export const registerUser = async (req: Request<{}, {}, RegisterInput>, res: Response) => {
    await authService.register(req.body);
    res.status(201).json({ message: "User registered successfully" })
}



/**
 * @desc     Login user
 * @route   /api/auth/login
 * @method  POST
 * @access  public
 */
export const loginUser = async (req: Request<{}, {}, LoginInput>, res: Response) => {
    const { user, accessToken, refreshToken } = await authService.login(req.body);

    setRefreshCookie(res, refreshToken);

    res.status(200).json({
        message: `Welcome back ${user.username}!`,
        token: accessToken,
        isAdmin: user.isAdmin,
        isBanned: user.isBanned
    })
}



/**
 * @desc     Sign in or sign up with a Google ID token
 * @route   /api/auth/google
 * @method  POST
 * @access  public
 */
export const googleLoginUser = async (req: Request<{}, {}, GoogleLoginInput>, res: Response) => {
    const { user, accessToken, refreshToken, isNewUser } = await authService.googleLogin(req.body);

    setRefreshCookie(res, refreshToken);

    res.status(200).json({
        message: isNewUser ? `Welcome to Wasfa ${user.username}!` : `Welcome back ${user.username}!`,
        token: accessToken,
        isAdmin: user.isAdmin,
        isBanned: user.isBanned,
        isNewUser,
    })
}



/**
 * @desc     refresh access token
 * @route   /api/auth/refresh-token
 * @method  POST
 * @access  private
 */
export const refreshToken = async (req: Request, res: Response) => {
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
}



/**
 * @desc     logout
 * @route   /api/auth/logout
 * @method  POST
 * @access  public
 */
export const logoutUser = async (req: Request, res: Response) => {
    const refreshToken = req.cookies.refreshToken;

    if (!refreshToken) {
        res.status(401).json({ message: "No refresh token provided!" });
        return
    }

    res.clearCookie("refreshToken", refreshCookieOptions());

    res.status(200).json({ message: "Logged out successfully" });
}



/**
 * @desc     verify user
 * @route   /api/auth/users/:userId/verify/:token
 * @method  GET
 * @access  public
 */
export const verifyUser = async (req: Request<{ userId: string, token: string }>, res: Response) => {
    await authService.verifyEmail(req.params.userId, req.params.token);
    res.status(200).json({ message: "User verified successfully!" });
}



/**
 * @desc     resend verification email
 * @route   /api/auth/users/:userId/resend-verification-token
 * @method  POST
 * @access  public
 */
export const resendVerificationToken = async (req: Request<{ userId: string }>, res: Response) => {
    await authService.resendVerification(req.params.userId);
    res.status(200).json({ message: "Verification email sent successfully!" });
}
