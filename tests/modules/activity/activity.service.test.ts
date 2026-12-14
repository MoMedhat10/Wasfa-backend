/**
 * The activity log behind the admin dashboard, against a real (in-memory) database.
 */
import { describe, it, expect } from "vitest";
import { Types } from "mongoose";
import Activity from "@modules/activity/activity.model";
import { listRecentActivities, logActivity } from "@modules/activity/activity.service";
import { useTestDb } from "../../helpers/db";
import { createUser } from "../../helpers/factories";

useTestDb();

/** `count` entries by `user`, each a second newer than the last ("Entry 1" is the oldest). */
async function logEntries(user: { _id: Types.ObjectId }, count: number) {
    const base = Date.now() - count * 1000;
    for (let i = 1; i <= count; i++) {
        const entry = await Activity.create({ user: user._id, action: "LOGGED_IN", details: { message: `Entry ${i}` } });
        await Activity.collection.updateOne({ _id: entry._id }, { $set: { createdAt: new Date(base + i * 1000) } });
    }
}

const messages = (result: { activities: { details?: Record<string, unknown> }[] }) =>
    result.activities.map((a) => a.details?.message);

describe("logActivity", () => {
    it("stores who did what, to what", async () => {
        const user = await createUser();

        await logActivity({
            user: user._id,
            action: "CREATED_RECIPE",
            targetId: user._id,
            targetModel: "Recipe",
            details: { message: "Made something" },
        });

        const [entry] = await Activity.find();
        expect(entry).toMatchObject({ action: "CREATED_RECIPE", targetModel: "Recipe", details: { message: "Made something" } });
        expect(entry.user.toString()).toBe(user._id.toString());
    });

    it("refuses an entry without a user", async () => {
        await expect(logActivity({ user: undefined, action: "LOGGED_IN" })).rejects.toThrow();
    });
});

describe("listRecentActivities", () => {
    it("lists the newest first, one page at a time", async () => {
        const user = await createUser();
        await logEntries(user, 5);

        const first = await listRecentActivities(1, 2);
        const last = await listRecentActivities(3, 2);

        expect(messages(first)).toEqual(["Entry 5", "Entry 4"]);
        expect(messages(last)).toEqual(["Entry 1"]);
        expect(first).toMatchObject({ total: 5, page: 1, limit: 2, totalPages: 3 });
    });

    it("keeps a stable order for entries made in the same millisecond, so pages don't repeat or skip any", async () => {
        const user = await createUser();
        const sameTime = new Date();
        for (let i = 1; i <= 4; i++) {
            const entry = await Activity.create({ user: user._id, action: "LOGGED_IN", details: { message: `Entry ${i}` } });
            await Activity.collection.updateOne({ _id: entry._id }, { $set: { createdAt: sameTime } });
        }

        const pages = [...messages(await listRecentActivities(1, 2)), ...messages(await listRecentActivities(2, 2))];

        expect(pages.sort()).toEqual(["Entry 1", "Entry 2", "Entry 3", "Entry 4"]);
    });

    it("includes the user's name and email, and nothing secret", async () => {
        const user = await createUser({ username: "mona", email: "mona@example.com" });
        await logEntries(user, 1);

        const [entry] = JSON.parse(JSON.stringify((await listRecentActivities(1, 5)).activities));

        expect(entry.user).toMatchObject({ username: "mona", email: "mona@example.com" });
        expect(entry.user).not.toHaveProperty("password");
        expect(entry.user).not.toHaveProperty("stripeCustomerId");
    });

    it("still lists an entry whose user was deleted", async () => {
        const user = await createUser();
        await logEntries(user, 1);
        await user.deleteOne();

        const result = await listRecentActivities(1, 5);

        expect(result.activities).toHaveLength(1);
        expect(result.activities[0].user).toBeNull();
    });
});
