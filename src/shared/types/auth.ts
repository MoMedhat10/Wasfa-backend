/** What an access or refresh token carries; set on req.user by the auth middleware. */
export type AuthUser = {
    _id: string,
    isAdmin: boolean,
    isBanned?: boolean
}
