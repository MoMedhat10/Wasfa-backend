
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

export function authHeader(user: TokenUser) {
    return { Authorization: `Bearer ${tokenFor(user)}` };
}
