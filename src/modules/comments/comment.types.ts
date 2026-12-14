/** Query string of GET /api/comments (the admin reviews table). Text from the URL: checked by listComments. */
export interface CommentFilter {
    /** "newest" (default), "oldest", "high-rated" or "low-rated". */
    sortBy?: unknown;
    /** Sent by the admin page; the sortBy names already say the direction. */
    sort?: unknown;
}
