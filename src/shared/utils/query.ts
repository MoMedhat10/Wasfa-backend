/**
 * Turn query-string values into safe MongoDB filters and pagination.
 * A client can send anything in a URL (?page=-1, ?search=(, ?search=a&search=b), so nothing here
 * trusts its input.
 */

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A case-insensitive "contains" filter for a text field, or undefined when there's nothing to search for.
 * Regex characters are matched literally, so "a.b" finds "a.b" and "(" doesn't crash the query.
 */
export const containsText = (value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return undefined;
    return { $regex: escapeRegex(value.trim()), $options: "i" };
};

/** A whole number ≥ 1, or undefined. */
const positiveInt = (value: unknown) => {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= 1 ? n : undefined;
};

/** page (≥ 1) and limit (1 to maxLimit) from the query string, and how many documents to skip. */
export const pagination = (
    query: { page?: unknown; limit?: unknown },
    { defaultLimit = 10, maxLimit = 100 } = {},
) => {
    const page = positiveInt(query.page) ?? 1;
    const limit = Math.min(positiveInt(query.limit) ?? defaultLimit, maxLimit);
    return { page, limit, skip: (page - 1) * limit };
};
