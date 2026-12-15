/**
 * Daily ingredient-search limits: guest 3, FREE 10, BASIC 30, PRO 60, admins unlimited.
 * Each distinct ingredient set counts once a day; a guest is counted by cookie and by IP.
 */
import { describe, it, expect, vi } from "vitest";
import { Types } from "mongoose";
import SearchUsage from "@modules/usage/searchUsage.model";
import { consumeSearch, getQuota, resolveAllowance, searchKey } from "@modules/usage/searchQuota.service";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createSubscription, createUser } from "../../helpers/factories";

useTestDb();

const NOW = new Date("2026-12-15T10:00:00Z");
const TOMORROW = new Date("2026-12-16T10:00:00Z");
const asUser = (user: { _id: Types.ObjectId; isAdmin?: boolean }) => ({ _id: user._id.toString(), isAdmin: user.isAdmin ?? false });
const guest = (guestId = "g1", ipKey = "1.1.1.1") => resolveAllowance({ guestId, ipKey });

/** Runs n different searches. */
const search = async (allowance: Awaited<ReturnType<typeof resolveAllowance>>, n: number, now = NOW) => {
    for (let i = 0; i < n; i++) await consumeSearch(allowance, [`item${i}`], now);
};

const expectLimit = async (promise: Promise<unknown>) => {
    const err: HttpError = await promise.then(() => { throw new Error("expected a 429"); }, e => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(429);
    expect(err.body.code).toBe("SEARCH_LIMIT");
    return err;
};

describe("searchKey", () => {
    it("ignores order and repeats", () => {
        expect(searchKey(["rice", "onion", "rice"])).toBe(searchKey(["onion", "rice"]));
    });
});

describe("resolveAllowance", () => {
    it("gives guests 3, keyed by cookie and IP", async () => {
        expect(await guest()).toEqual({ plan: "GUEST", keys: ["g:g1", "ip:1.1.1.1"], limit: 3 });
    });

    it("keys a guest by whatever is known", async () => {
        expect((await resolveAllowance({ guestId: "g1" })).keys).toEqual(["g:g1"]);
    });

    it.each([
        [undefined, 10],
        ["BASIC", 30],
        ["PRO", 60],
    ] as const)("gives a %s user %i", async (plan, limit) => {
        const user = await createUser(plan ? { plan } : {});

        expect(await resolveAllowance({ user: asUser(user) })).toEqual({
            plan: plan ?? "FREE", keys: [`u:${user._id}`], limit,
        });
    });

    it("treats a past_due subscriber as FREE", async () => {
        const user = await createUser();
        await createSubscription({ user, plan: "PRO", status: "past_due" });

        expect((await resolveAllowance({ user: asUser(user) })).limit).toBe(10);
    });

    it("doesn't limit admins", async () => {
        const admin = await createUser({ isAdmin: true });

        expect(await resolveAllowance({ user: asUser(admin) })).toEqual({ plan: "ADMIN", keys: [], limit: null });
    });
});

describe("consumeSearch", () => {
    it("counts each new search and reports what is left", async () => {
        const allowance = await guest();

        const first = await consumeSearch(allowance, ["rice"], NOW);
        const second = await consumeSearch(allowance, ["onion"], NOW);

        expect(first).toMatchObject({ plan: "GUEST", limit: 3, used: 1, remaining: 2 });
        expect(second).toMatchObject({ used: 2, remaining: 1, resetAt: "2026-12-15T22:00:00.000Z" });
    });

    it("doesn't count the same ingredients twice in a day, in any order", async () => {
        const allowance = await guest();
        await consumeSearch(allowance, ["rice", "onion"], NOW);

        const again = await consumeSearch(allowance, ["onion", "rice"], NOW);

        expect(again).toMatchObject({ used: 1, remaining: 2 });
    });

    it("refuses a new search once the limit is used up, with the quota in the body", async () => {
        const allowance = await guest();
        await search(allowance, 3);

        const err = await expectLimit(consumeSearch(allowance, ["new"], NOW));

        expect(err.body.quota).toMatchObject({ plan: "GUEST", limit: 3, used: 3, remaining: 0 });
    });

    it("still allows repeating a search made today after the limit is reached", async () => {
        const allowance = await guest();
        await search(allowance, 3);

        expect(await consumeSearch(allowance, ["item0"], NOW)).toMatchObject({ used: 3, remaining: 0 });
    });

    it("blocks a guest by IP even with a new cookie", async () => {
        await search(await guest("g1", "1.1.1.1"), 3);

        await expectLimit(consumeSearch(await guest("g2", "1.1.1.1"), ["new"], NOW));
    });

    it("blocks a guest by cookie even from a new IP", async () => {
        await search(await guest("g1", "1.1.1.1"), 3);

        await expectLimit(consumeSearch(await guest("g1", "2.2.2.2"), ["new"], NOW));
    });

    it("gives the cookie's count back when the IP refuses the search", async () => {
        await search(await guest("other", "1.1.1.1"), 3);
        const allowance = await guest("fresh", "1.1.1.1");

        // Read the IP as having room, so the cookie is counted before the IP's full document refuses.
        const real = SearchUsage.find.bind(SearchUsage);
        const find = vi.spyOn(SearchUsage, "find").mockImplementationOnce(() => real({ key: "none" }));
        await expectLimit(consumeSearch(allowance, ["new"], NOW));
        find.mockRestore();

        expect(await SearchUsage.findOne({ key: "g:fresh" }).lean()).toMatchObject({ queries: [] });
    });

    it("never lets racing searches past the limit", async () => {
        const allowance = await guest();

        const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => i).map(i => consumeSearch(allowance, [`r${i}`], NOW)));

        expect(results.filter(r => r.status === "fulfilled")).toHaveLength(3);
        expect(results.filter(r => r.status === "rejected").every(r => (r as PromiseRejectedResult).reason.status === 429)).toBe(true);
        expect((await SearchUsage.findOne({ key: "g:g1" }).lean())!.queries).toHaveLength(3);
    });

    it("doesn't mistake losing the race to create today's document for a full one", async () => {
        const allowance = await guest();
        const real = SearchUsage.updateOne.bind(SearchUsage);
        vi.spyOn(SearchUsage, "updateOne")
            .mockRejectedValueOnce(Object.assign(new Error("E11000 duplicate key"), { code: 11000 }))
            .mockImplementation(real as typeof SearchUsage.updateOne);

        expect(await consumeSearch(allowance, ["rice"], NOW)).toMatchObject({ used: 1, remaining: 2 });
    });

    it("starts again the next Cairo day", async () => {
        const allowance = await guest();
        await search(allowance, 3);

        expect(await consumeSearch(allowance, ["new"], TOMORROW)).toMatchObject({ used: 1, remaining: 2 });
    });

    it("gives a user their plan's limit", async () => {
        const allowance = await resolveAllowance({ user: asUser(await createUser({ plan: "BASIC" })) });
        await search(allowance, 30);

        await expectLimit(consumeSearch(allowance, ["new"], NOW));
    });

    it("never limits an admin", async () => {
        const allowance = await resolveAllowance({ user: asUser(await createUser({ isAdmin: true })) });

        expect(await consumeSearch(allowance, ["rice"], NOW)).toMatchObject({ plan: "ADMIN", limit: null, remaining: null, used: 0 });
        expect(await SearchUsage.countDocuments()).toBe(0);
    });

    it("passes on database errors that aren't the limit", async () => {
        const allowance = await guest();
        vi.spyOn(SearchUsage, "updateOne").mockRejectedValueOnce(new Error("db down"));

        await expect(consumeSearch(allowance, ["rice"], NOW)).rejects.toThrow("db down");
    });
});

describe("getQuota", () => {
    it("reports today's usage without counting", async () => {
        const allowance = await guest();
        await search(allowance, 2);

        expect(await getQuota(allowance, NOW)).toMatchObject({ used: 2, remaining: 1 });
        expect(await getQuota(allowance, NOW)).toMatchObject({ used: 2 });
    });

    it("reports a guest's busiest key", async () => {
        await search(await guest("g1", "1.1.1.1"), 2);

        expect(await getQuota(await guest("g2", "1.1.1.1"), NOW)).toMatchObject({ used: 2, remaining: 1 });
    });

    it("is unlimited for admins", async () => {
        const allowance = await resolveAllowance({ user: asUser(await createUser({ isAdmin: true })) });

        expect(await getQuota(allowance, NOW)).toEqual({
            plan: "ADMIN", limit: null, used: 0, remaining: null, resetAt: "2026-12-15T22:00:00.000Z",
        });
    });
});
