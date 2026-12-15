import crypto from "crypto";
import { CookieOptions, Request, Response } from "express";
import { ipKeyGenerator } from "express-rate-limit";
import { SearcherIdentity } from "./searchQuota.service";


/** The cookie that tells one guest browser from another, for the guest search limit. */
export const GUEST_COOKIE = "wasfa_gid";
const GUEST_COOKIE_MAX_AGE = 365 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const guestCookieOptions = (): CookieOptions => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: GUEST_COOKIE_MAX_AGE,
});


/**
 * Who is searching. A logged-in user is known by their token; a guest by a cookie (set here on
 * their first search) and by IP, so clearing cookies or switching networks alone doesn't reset the limit.
 */
export const searcherFrom = (req: Request, res: Response): SearcherIdentity => {
    if (req.user) {
        return { user: req.user };
    }

    let guestId = req.cookies?.[GUEST_COOKIE] as string | undefined;
    if (!guestId || !UUID.test(guestId)) {
        guestId = crypto.randomUUID();
        res.cookie(GUEST_COOKIE, guestId, guestCookieOptions());
    }

    return { guestId, ipKey: req.ip ? ipKeyGenerator(req.ip) : undefined };
};
