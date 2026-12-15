import { OAuth2Client } from "google-auth-library";
import { HttpError } from "@shared/errors/HttpError";
import { logger } from "@shared/utils/logger";


/** What the app uses from a verified Google ID token. */
export interface GoogleProfile {
    /** Google's stable account id (`sub`). */
    googleId: string;
    email: string;
    emailVerified: boolean;
    /**
     * Google itself manages this address (Gmail, or a Workspace domain: the `hd` claim), so it
     * vouches that the account owner owns the mailbox. For other addresses Google only checked
     * ownership once, when the Google account was made.
     */
    isGoogleManagedEmail: boolean;
    name: string;
    picture: string | null;
}

const client = new OAuth2Client();

const GMAIL_DOMAINS = ["gmail.com", "googlemail.com"];

const invalidCredential = () => new HttpError(401, "Invalid Google credential.");


/**
 * Verify an ID token from Google Identity Services: signature (Google's public certs),
 * issuer, expiry, and that it was issued for our client ID. Any failure is a 401.
 */
export const verifyGoogleIdToken = async (idToken: string): Promise<GoogleProfile> => {
    let payload;
    try {
        const ticket = await client.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID! });
        payload = ticket.getPayload();
    }
    catch (err) {
        logger.debug({ err }, "Google ID token verification failed");
        throw invalidCredential();
    }

    if (!payload?.sub || !payload.email) {
        throw invalidCredential();
    }

    const email = payload.email.toLowerCase();

    return {
        googleId: payload.sub,
        email,
        emailVerified: payload.email_verified === true,
        isGoogleManagedEmail: Boolean(payload.hd) || GMAIL_DOMAINS.includes(email.split("@")[1]),
        name: payload.name ?? payload.given_name ?? "",
        picture: payload.picture ?? null,
    };
};
