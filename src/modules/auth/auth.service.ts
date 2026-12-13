import bcrypt from "bcryptjs"
import jwt from "jsonwebtoken";
import User from "@modules/users/user.model"
import { logActivity } from "@modules/activity/activity.service";
import { sendEmail } from "@shared/integrations/email";
import { HttpError } from "@shared/errors/HttpError";
import { AuthUser } from "@shared/types/auth";
import { assertValid } from "@shared/utils/validation";
import { generateAccessToken, generateRefreshToken } from "./auth.tokens";
import { generateVerificationEmailTemplate } from "./auth.emails";
import { loginSchema, registerSchema } from "./auth.validation";
import { createVerificationToken, findOrCreateVerificationToken, findVerificationToken } from "@modules/verification/verificationToken.service";


export interface Credentials {
    username?: string;
    email?: string;
    password?: string;
    rememberMe?: boolean;
}


/** Create an unverified account and email the verification link. */
export const register = async (data: Credentials) => {
    const { username, email, password } = data;
    assertValid(registerSchema, data);

    // check if the user is already registered
    const existing = await User.findOne({ email });
    if (existing) {
        throw new HttpError(400, "user already exists.");
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password!, salt);


    const newUser = new User({
        username,
        email,
        password: hashedPassword
    })
    await newUser.save();

    const verificationToken = await createVerificationToken(newUser._id);

    const template = generateVerificationEmailTemplate({ username: newUser.username!, id: newUser._id.toString() }, verificationToken.token);

    await sendEmail({
        userEmail: email!,
        subject: "Verify your email",
        htmlContent: template,
        senderName: "Wasfa"
    })

    await logActivity({
        user: newUser._id,
        action: "REGISTERED_USER",
        targetId: newUser._id,
        targetModel: "User",
        details: {
            message: `New user registered: ${newUser.username}`
        }
    });
};


/** Check the credentials of a verified user and issue their tokens. */
export const login = async (data: Credentials) => {
    const { email, password } = data;
    assertValid(loginSchema, data);

    const user = await User.findOne({ email });
    if (!user) {
        throw new HttpError(400, "invalid email or password.");
    }

    if (!user.isVerified) {
        throw new HttpError(400, "please verify your account to login.");
    }

    const isPasswordValid = await bcrypt.compare(password!, user.password);
    if (!isPasswordValid) {
        throw new HttpError(400, "Invalid email or password.");
    }

    const accessToken = generateAccessToken({ _id: user._id.toString(), isAdmin: user.isAdmin, isBanned: user.isBanned });
    const refreshToken = generateRefreshToken({ _id: user._id.toString(), isAdmin: user.isAdmin });

    await logActivity({
        user: user._id,
        action: "LOGGED_IN",
        targetId: user._id,
        targetModel: "User",
        details: {
            message: `User ${user.username} logged in`
        }
    });

    return { user, accessToken, refreshToken };
};


/** A new access token for a valid refresh token, carrying the user's current flags. */
export const refreshAccessToken = async (refreshToken: string) => {
    let user;
    try {
        const decodedPayLoad = jwt.verify(refreshToken, process.env.TOKENS_SECRET_KEY!) as AuthUser;
        user = await User.findById(decodedPayLoad._id);
    }
    catch (error) {
        console.error("Refresh token verification failed:", error);
        throw new HttpError(401, "Invalid refresh token");
    }

    if (!user) {
        throw new HttpError(401, "User not found");
    }

    // Generate new access token with fresh user data
    return generateAccessToken({
        _id: user._id.toString(),
        isAdmin: user.isAdmin,
        isBanned: user.isBanned
    });
};


/** Mark the account verified when the emailed link is valid. */
export const verifyEmail = async (userId: string, token: string) => {
    const user = await User.findById(userId);
    if (!user) {
        console.log("User not found!");
        throw new HttpError(404, "User not found!");
    }

    const verificationToken = await findVerificationToken(user._id, token);

    if (!verificationToken) {
        console.log("Invalid link!");
        throw new HttpError(400, "Invalid link!");
    }
    user.isVerified = true;
    await user.save();
    await verificationToken.deleteOne();


    await logActivity({
        user: user._id,
        action: "VERIFIED_EMAIL",
        targetId: user._id,
        targetModel: "User",
        details: {
            message: `User ${user.username} verified their email`
        }
    });
};


/** Email the verification link again (reusing the pending token). */
export const resendVerification = async (userId: string) => {
    if (!userId) {
        throw new HttpError(400, "User ID is required!");
    }

    const user = await User.findById(userId);
    if (!user) {
        throw new HttpError(404, "User not found!");
    }

    if (user.isVerified) {
        throw new HttpError(400, "User already verified!");
    }

    const verificationToken = await findOrCreateVerificationToken(user._id);
    const template = generateVerificationEmailTemplate({ username: user.username!, id: user._id.toString() }, verificationToken.token);

    try {
        await sendEmail({
            userEmail: user.email!,
            subject: "Verify your email",
            htmlContent: template,
            senderName: "Wasfa"
        })
    }
    catch (err: unknown) {
        throw new HttpError(500, err instanceof Error ? err.message : "Something went wrong!");
    }
};
