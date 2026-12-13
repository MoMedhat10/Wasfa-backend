/** Every action written to the activity log. */
export type ActivityAction =
    | "REGISTERED_USER"
    | "VERIFIED_EMAIL"
    | "LOGGED_IN"
    | "REQUESTED_RESET_PASSWORD"
    | "RESET_PASSWORD"
    | "DELETED_ACCOUNT"
    | "BANNED_USER"
    | "UNBANNED_USER"
    | "CREATED_RECIPE"
    | "UPDATED_RECIPE"
    | "UPDATED_RECIPE_IMAGE"
    | "DELETED_RECIPE"
    | "CREATED_COMMENT"
    | "UPDATED_COMMENT"
    | "DELETED_COMMENT";

/** Collections an activity can point at (stored as targetModel). */
export type ActivityTarget = "User" | "Recipe" | "Comment";
