import bcrypt from "bcryptjs"
import jwt from "jsonwebtoken";
import User from "@modules/users/user.model"
import { logActivity } from "@modules/activity/activity.service";
import { sendVerificationEmail } from "@modules/email/email.service";
import { HttpError } from "@shared/errors/HttpError";
import { logger } from "@shared/utils/logger";
import { AuthUser } from "@shared/types/auth";
import { generateAccessToken, generateRefreshToken } from "./auth.tokens";
import { LoginInput, RegisterInput } from "./auth.validation";
import { findValidToken, issueToken } from "@modules/verification/verificationToken.service";
import VerificationToken from "@modules/verification/verificationToken.model";
import { Types } from "mongoose";


/** The same answer for an unknown email and a wrong password, so accounts can't be discovered. */
const invalidCredentials = () => new HttpError(400, "Invalid email or password.");

/** Banned users are refused; isBanned lets the app show its banned page. */
const bannedError = () => new HttpError(403, "Your account is banned", { isBanned: true });

/** A user id from a link; a mangled one is simply an unknown user (404), not a server error. */
const findUserFromLink = async (userId: string) => {
    const user = Types.ObjectId.isValid(userId) ? await User.findById(userId) : null;
    if (!user) {
        throw new HttpError(404, "User not found!");
    }
    return user;
};


/** Create an unverified account and email the verification link. Input is checked by registerSchema on the route. */
export const register = async (data: RegisterInput) => {
    const { username, email, password } = data;

    // check if the user is already registered
    const existing = await User.findOne({ email });
    if (existing) {
        throw new HttpError(400, "user already exists.");
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);


    const newUser = new User({
        username,
        email,
        password: hashedPassword
    })
    await newUser.save();

    const verificationToken = await issueToken(newUser._id, "verify-email");

    try {
        await sendVerificationEmail({ email: newUser.email, username: newUser.username, userId: newUser._id.toString() }, verificationToken.token);
    } catch (err) {
        // Without the email the account could never be verified, and the address would stay
        // taken: remove it so the user can simply register again.
        logger.error({ err, userId: newUser._id.toString() }, "Failed to send verification email; removing the new account");
        await VerificationToken.deleteMany({ userId: newUser._id });
        await User.findByIdAndDelete(newUser._id);
        throw new HttpError(500, "Failed to send verification email!");
    }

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
export const login = async (data: LoginInput) => {
    const { email, password } = data;

    const user = await User.findOne({ email });
    if (!user) {
        throw invalidCredentials();
    }

    // The password is checked first: only its owner learns that the account is unverified or banned.
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
        throw invalidCredentials();
    }

    if (!user.isVerified) {
        throw new HttpError(400, "please verify your account to login.");
    }

    if (user.isBanned) {
        throw bannedError();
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
        logger.debug({ err: error }, "Refresh token verification failed");
        throw new HttpError(401, "Invalid refresh token");
    }

    if (!user) {
        throw new HttpError(401, "User not found");
    }

    // A ban ends the session at the next refresh (access tokens live 5 minutes).
    if (user.isBanned) {
        throw bannedError();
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
    const user = await findUserFromLink(userId);

    const verificationToken = await findValidToken(user._id, token, "verify-email");

    if (!verificationToken) {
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

    const user = await findUserFromLink(userId);

    if (user.isVerified) {
        throw new HttpError(400, "User already verified!");
    }

    const verificationToken = await issueToken(user._id, "verify-email");

    try {
        await sendVerificationEmail({ email: user.email!, username: user.username!, userId: user._id.toString() }, verificationToken.token);
    }
    catch (err: unknown) {
        // Brevo's own message can describe our configuration; it goes to the logs, not the client.
        logger.error({ err, userId: user._id.toString() }, "Failed to resend verification email");
        throw new HttpError(500, "Failed to send verification email!");
    }
};
