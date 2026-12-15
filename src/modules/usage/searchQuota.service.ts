import SearchUsage from "./searchUsage.model";
import { getUserPlan, SEARCH_LIMITS, Searcher } from "@modules/billing/plans";
import { HttpError } from "@shared/errors/HttpError";
import { AuthUser } from "@shared/types/auth";
import { cairoDay, nextCairoMidnight } from "@shared/utils/cairoDay";


/** Who is asking, as the controller reads it from the request. */
export interface SearcherIdentity {
    user?: AuthUser;
    /** The guest cookie's id; only used when there is no user. */
    guestId?: string;
    /** The client's IP, already grouped (IPv6 by /64); only used when there is no user. */
    ipKey?: string;
}

/** A searcher's allowance: the usage documents it counts against, and how many searches a day. */
export interface SearchAllowance {
    plan: Searcher | "ADMIN";
    /** Every key must stay under the limit; a guest is counted by cookie and by IP. */
    keys: string[];
    /** null: no limit (admins). */
    limit: number | null;
}

/** What the client is told about today's searches. */
export interface SearchQuota {
    plan: Searcher | "ADMIN";
    limit: number | null;
    used: number;
    remaining: number | null;
    /** ISO time the count goes back to zero (midnight in Cairo). */
    resetAt: string;
}


/** One search's identity: the same ingredients in any order are the same search. */
export const searchKey = (terms: string[]) => [...new Set(terms)].sort().join(",");


export const resolveAllowance = async ({ user, guestId, ipKey }: SearcherIdentity): Promise<SearchAllowance> => {
    if (user?.isAdmin) {
        return { plan: "ADMIN", keys: [], limit: null };
    }
    if (user) {
        const plan = await getUserPlan(user._id);
        return { plan, keys: [`u:${user._id}`], limit: SEARCH_LIMITS[plan] };
    }
    const keys = [guestId && `g:${guestId}`, ipKey && `ip:${ipKey}`].filter((k): k is string => !!k);
    return { plan: "GUEST", keys, limit: SEARCH_LIMITS.GUEST };
};


const toQuota = (allowance: SearchAllowance, used: number, now: Date): SearchQuota => ({
    plan: allowance.plan,
    limit: allowance.limit,
    used,
    remaining: allowance.limit === null ? null : Math.max(0, allowance.limit - used),
    resetAt: nextCairoMidnight(now).toISOString(),
});

const limitReached = (allowance: SearchAllowance, now: Date) =>
    new HttpError(429, `You've used all ${allowance.limit} of today's searches`, {
        code: "SEARCH_LIMIT",
        quota: toQuota(allowance, allowance.limit!, now),
    });

const todaysQueries = async (keys: string[], day: string) => {
    const docs = await SearchUsage.find({ key: { $in: keys }, day }).select("key queries").lean();
    const byKey = new Map(docs.map(d => [d.key, d.queries]));
    return keys.map(key => ({ key, queries: byKey.get(key) ?? [] }));
};


const isDuplicateKey = (err: unknown) => (err as { code?: number }).code === 11000;

/**
 * Adds q to the key's document for the day while it has room; true if it was added.
 * Throws a duplicate-key error when the document is full.
 */
const countIn = async (key: string, day: string, q: string, limit: number): Promise<boolean> => {
    const add = () => SearchUsage.updateOne(
        { key, day, [`queries.${limit - 1}`]: { $exists: false } },
        { $addToSet: { queries: q } },
        { upsert: true },
    );
    let result;
    try {
        result = await add();
    } catch (err) {
        // Two first searches of the day can both try to create the document; the loser collides
        // although the document has room. Once more: now it exists, so only a full one collides.
        if (!isDuplicateKey(err)) throw err;
        result = await add();
    }
    return !!(result.modifiedCount || result.upsertedCount);
};


/** Today's usage, without counting anything. */
export const getQuota = async (allowance: SearchAllowance, now: Date = new Date()): Promise<SearchQuota> => {
    if (allowance.limit === null || !allowance.keys.length) {
        return toQuota(allowance, 0, now);
    }
    const usage = await todaysQueries(allowance.keys, cairoDay(now));
    return toQuota(allowance, Math.max(...usage.map(u => u.queries.length)), now);
};


/**
 * Counts one search against the allowance, or throws 429 when today's limit is used up.
 * Repeating a search already made today is free (reloads, retries and shared links don't add up).
 */
export const consumeSearch = async (allowance: SearchAllowance, terms: string[], now: Date = new Date()): Promise<SearchQuota> => {
    const { limit } = allowance;
    if (limit === null || !allowance.keys.length) {
        return toQuota(allowance, 0, now);
    }

    const q = searchKey(terms);
    const day = cairoDay(now);
    const usage = await todaysQueries(allowance.keys, day);

    const pending = usage.filter(u => !u.queries.includes(q));
    if (pending.some(u => u.queries.length >= limit)) {
        throw limitReached(allowance, now);
    }

    // The filter only matches while the array has room. A full document makes it miss, the
    // upsert then collides with the unique (key, day) index, and that collision means "limit reached".
    // Two searches racing for the last slot can't both get it.
    const counted: string[] = [];
    try {
        for (const { key } of pending) {
            if (await countIn(key, day, q, limit)) counted.push(key);
        }
    } catch (err) {
        if (!isDuplicateKey(err)) throw err;
        // A guest counted by cookie but refused by IP gets nothing, so take the cookie's count back.
        if (counted.length) {
            await SearchUsage.updateMany({ key: { $in: counted }, day }, { $pull: { queries: q } });
        }
        throw limitReached(allowance, now);
    }

    const used = Math.max(...usage.map(u => u.queries.length + (u.queries.includes(q) ? 0 : 1)));
    return toQuota(allowance, Math.min(used, limit), now);
};
