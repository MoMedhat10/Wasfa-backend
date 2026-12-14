/**
 * Log a test user in without going through /login.
 *
 *   const user = await createUser();
 *   await request(app).get(`/api/profile/${user._id}`).set(authHeader(user));
 *
 * The token is made with the app's own generateAccessToken and the test secret
 * (TOKENS_SECRET_KEY in vitest.config.mts), so protectedRoute accepts it.
 */
import { generateAccessToken } from "@modules/auth/auth.tokens";

interface TokenUser {
    _id: { toString(): string };
    isAdmin?: boolean;
    isBanned?: boolean;
}

export function tokenFor(user: TokenUser) {
    return generateAccessToken({
        _id: user._id.toString(),
        isAdmin: user.isAdmin ?? false,
        isBanned: user.isBanned ?? false,
    });
}

/** `{ Authorization: "Bearer <token>" }`, ready for Supertest's .set(). */
export function authHeader(user: TokenUser) {
    return { Authorization: `Bearer ${tokenFor(user)}` };
}
