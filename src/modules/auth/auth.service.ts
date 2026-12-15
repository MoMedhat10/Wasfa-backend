import bcrypt from "bcryptjs"
import crypto from "crypto";
import jwt from "jsonwebtoken";
import User from "@modules/users/user.model"
import { logActivity } from "@modules/activity/activity.service";
import { sendVerificationEmail } from "@modules/email/email.service";
import { HttpError } from "@shared/errors/HttpError";
import { logger } from "@shared/utils/logger";
import { AuthUser } from "@shared/types/auth";
import { generateAccessToken, generateRefreshToken } from "./auth.tokens";
import { GoogleLoginInput, LoginInput, RegisterInput } from "./auth.validation";
import { findValidToken, issueToken } from "@modules/verification/verificationToken.service";
import VerificationToken from "@modules/verification/verificationToken.model";
import { findUserFromLink } from "@modules/users/user.lookup";
import { GoogleProfile, verifyGoogleIdToken } from "@shared/integrations/google";


const invalidCredentials = () => new HttpError(400, "Invalid email or password.");

const bannedError = () => new HttpError(403, "Your account is banned", { isBanned: true });

type UserDoc = InstanceType<typeof User>;


const issueSession = async (user: UserDoc) => {
    const accessToken = generateAccessToken({ _id: user._id.toString(), isAdmin: user.isAdmin, isBanned: user.isBanned });
    const refreshToken = generateRefreshToken({ _id: user._id.toString(), isAdmin: user.isAdmin }, user.tokenVersion);

    await logActivity({
        user: user._id,
        action: "LOGGED_IN",
        targetId: user._id,
        targetModel: "User",
        details: {
            message: `User ${user.username} logged in`
        }
    });

    return { accessToken, refreshToken };
};


export const register = async (data: RegisterInput) => {
    const { username, email, password } = data;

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


export const login = async (data: LoginInput) => {
    const { email, password } = data;

    const user = await User.findOne({ email });
    if (!user) {
        throw invalidCredentials();
    }

    if (!user.password) {
        throw invalidCredentials();
    }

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

    const { accessToken, refreshToken } = await issueSession(user);
    return { user, accessToken, refreshToken };
};


/**
 * A username that passes registerSchema (2-20 of a-z, A-Z, 0-9, _), made from the Google
 * name or the email's local part. Names with no Latin letters get a random one.
 * Usernames are not unique, so no collision check is needed.
 */
export const toUsername = (name: string, email: string) => {
    for (const candidate of [name, email.split("@")[0]]) {
        const cleaned = cleanUsername(candidate);
        if (cleaned.length >= 2) return cleaned;
    }
    return `user_${crypto.randomBytes(3).toString("hex")}`;
};

const cleanUsername = (text: string) => text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")   // drop accents: "José" → "Jose"
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 20)
    .replace(/_$/, "");


const isDuplicateKeyError = (err: unknown) =>
    typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000;


/** The account for this Google identity: found by googleId, linked by email, or created. */
const findOrCreateGoogleUser = async (profile: GoogleProfile, retryOnRace = true): Promise<{ user: UserDoc, isNewUser: boolean }> => {
    const byGoogleId = await User.findOne({ googleId: profile.googleId });
    if (byGoogleId) {
        return { user: byGoogleId, isNewUser: false };
    }

    const byEmail = await User.findOne({ email: profile.email });
    if (byEmail) {
        // Refused before anything about the account changes.
        if (byEmail.isBanned) {
            throw bannedError();
        }

        // The address now belongs to another Google account than the one linked before.
        if (byEmail.googleId) {
            throw new HttpError(409, "This email is linked to a different Google account.");
        }

        // Outside Gmail and Workspace, Google doesn't vouch that this Google account still owns
        // the mailbox (a past owner of the address could have made it), so it can't claim an account.
        if (!profile.isGoogleManagedEmail) {
            throw new HttpError(409, "An account with this email already exists. Sign in with your email and password.");
        }

        byEmail.googleId = profile.googleId;
        byEmail.avatar ??= profile.picture;

        // Nobody ever proved they own this address with a password account. Google just did:
        // drop that password, so whoever registered with it can't sign in to the owner's account.
        if (!byEmail.isVerified) {
            byEmail.password = null;
            byEmail.isVerified = true;
            // Sessions started with the dropped password end at their next refresh.
            byEmail.tokenVersion += 1;
            await VerificationToken.deleteMany({ userId: byEmail._id, purpose: "verify-email" });
        }

        await byEmail.save();
        return { user: byEmail, isNewUser: false };
    }

    try {
        const user = await User.create({
            username: toUsername(profile.name, profile.email),
            email: profile.email,
            googleId: profile.googleId,
            avatar: profile.picture,
            // Google has verified the address.
            isVerified: true,
        });

        await logActivity({
            user: user._id,
            action: "REGISTERED_USER",
            targetId: user._id,
            targetModel: "User",
            details: {
                message: `New user registered with Google: ${user.username}`
            }
        });

        return { user, isNewUser: true };
    }
    catch (err) {
        // Two first sign-ins at once: the other request created the account a moment ago.
        if (retryOnRace && isDuplicateKeyError(err)) {
            return findOrCreateGoogleUser(profile, false);
        }
        throw err;
    }
};


/** Sign in (or sign up) with a Google ID token, ending in the same session as a password login. */
export const googleLogin = async (data: GoogleLoginInput) => {
    const profile = await verifyGoogleIdToken(data.credential);

    if (!profile.emailVerified) {
        throw new HttpError(400, "Your Google email is not verified.");
    }

    const { user, isNewUser } = await findOrCreateGoogleUser(profile);

    if (user.isBanned) {
        throw bannedError();
    }

    const { accessToken, refreshToken } = await issueSession(user);
    return { user, accessToken, refreshToken, isNewUser };
};


/** A new access token for a valid refresh token, carrying the user's current flags. */
export const refreshAccessToken = async (refreshToken: string) => {
    let user;
    let tokenVersion = 0;
    try {
        const decodedPayLoad = jwt.verify(refreshToken, process.env.TOKENS_SECRET_KEY!) as AuthUser;
        user = await User.findById(decodedPayLoad._id);
        tokenVersion = (decodedPayLoad as AuthUser & { tv?: number }).tv ?? 0;
    }
    catch (error) {
        logger.debug({ err: error }, "Refresh token verification failed");
        throw new HttpError(401, "Invalid refresh token");
    }

    if (!user) {
        throw new HttpError(401, "User not found");
    }

    // The password changed (or was dropped) since this session started.
    if (tokenVersion !== (user.tokenVersion ?? 0)) {
        throw new HttpError(401, "Invalid refresh token");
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
