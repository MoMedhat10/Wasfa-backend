/**
 * The users service, against a real (in-memory) database. Stripe is spied on (helpers/mocks).
 */
import "../../helpers/mocks";
import { describe, it, expect, beforeEach } from "vitest";
import { Types } from "mongoose";
import User from "@modules/users/user.model";
import Comment from "@modules/comments/comment.model";
import Subscription from "@modules/billing/subscription.model";
import Activity from "@modules/activity/activity.model";
import VerificationToken from "@modules/verification/verificationToken.model";
import ShoppingList from "@modules/shopping/shoppingList.model";
import { issueToken } from "@modules/verification/verificationToken.service";
import * as users from "@modules/users/users.service";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { mockStripe } from "../../helpers/mocks";
import { createComment, createRecipe, createSubscription, createUser } from "../../helpers/factories";

useTestDb();

async function errorFrom(fn: () => Promise<unknown>): Promise<HttpError> {
    try {
        await fn();
    } catch (error) {
        if (error instanceof HttpError) return error;
        throw error;
    }
    throw new Error("expected an HttpError to be thrown");
}

/** What the auth middleware puts on req.user. */
const asRequester = (user: { _id: Types.ObjectId; isAdmin?: boolean }) => ({
    _id: user._id.toString(),
    isAdmin: user.isAdmin ?? false,
});

const unknownId = () => new Types.ObjectId().toString();

// ---------------------------------------------------------------------------

describe("getProfile", () => {
    it("gives the owner their profile, without the password", async () => {
        const user = await createUser({ username: "mona" });

        const profile = await users.getProfile(user._id.toString(), asRequester(user));
        const json = JSON.parse(JSON.stringify(profile));

        expect(json.username).toBe("mona");
        expect(json).not.toHaveProperty("password");
    });

    it("includes the user's comments (with the recipe name) and favourite recipes", async () => {
        const user = await createUser();
        const recipe = await createRecipe({ name: "Koshari" });
        await createComment({ user, recipe, body: "Loved it" });
        await User.findByIdAndUpdate(user._id, { favoriteRecipes: [recipe._id] });

        const profile = await users.getProfile(user._id.toString(), asRequester(user));
        const json = JSON.parse(JSON.stringify(profile));

        expect(json.comments).toHaveLength(1);
        expect(json.comments[0].body).toBe("Loved it");
        expect(json.comments[0].recipe.name).toBe("Koshari"); // the comment's toJSON renames recipeId → recipe
        expect(json.favoriteRecipes.map((r: { name: string }) => r.name)).toEqual(["Koshari"]);
    });

    it("refuses another user with 403 (logged in, but not allowed)", async () => {
        // 403, not 401: a 401 tells the frontend the token is bad, so it would refresh it and retry for nothing.
        const owner = await createUser();
        const other = await createUser();

        const error = await errorFrom(() => users.getProfile(owner._id.toString(), asRequester(other)));

        expect(error.status).toBe(403);
    });

    it("gives 404 for a user that doesn't exist", async () => {
        const someone = await createUser();

        const error = await errorFrom(() => users.getProfile(unknownId(), asRequester(someone)));

        expect(error.status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("deleteUser", () => {
    let stripe: ReturnType<typeof mockStripe>;
    beforeEach(() => {
        stripe = mockStripe();
    });

    it("deletes the user", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();

        await users.deleteUser(user._id.toString(), asRequester(admin));

        expect(await User.findById(user._id)).toBeNull();
    });

    it("deletes the user's comments, and only theirs", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();
        const other = await createUser();
        await createComment({ user });
        await createComment({ user });
        await createComment({ user: other });

        await users.deleteUser(user._id.toString(), asRequester(admin));

        expect(await Comment.countDocuments({ userId: user._id })).toBe(0);
        expect(await Comment.countDocuments({ userId: other._id })).toBe(1);
    });

    it("deletes the user's shopping list, and only theirs", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();
        const other = await createUser();
        await ShoppingList.create({ user: user._id, items: [{ name: "rice" }] });
        await ShoppingList.create({ user: other._id, items: [{ name: "eggs" }] });

        await users.deleteUser(user._id.toString(), asRequester(admin));

        expect(await ShoppingList.countDocuments({ user: user._id })).toBe(0);
        expect(await ShoppingList.countDocuments({ user: other._id })).toBe(1);
    });

    it("deletes the user's emailed-link tokens", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser({ isVerified: false });
        await issueToken(user._id, "verify-email");
        await issueToken(user._id, "reset-password");

        await users.deleteUser(user._id.toString(), asRequester(admin));

        expect(await VerificationToken.countDocuments({ userId: user._id })).toBe(0);
    });

    it("cancels a live Stripe subscription, then removes the subscription record", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();
        const subscription = await createSubscription({ user, plan: "PRO" });
        stripe.subscriptionsCancel.mockResolvedValue({ id: subscription.stripeSubscriptionId, status: "canceled" } as any);

        await users.deleteUser(user._id.toString(), asRequester(admin));

        expect(stripe.subscriptionsCancel).toHaveBeenCalledOnce();
        expect(stripe.subscriptionsCancel).toHaveBeenCalledWith(subscription.stripeSubscriptionId);
        expect(await Subscription.countDocuments({ user: user._id })).toBe(0);
    });

    it.each([["trialing"], ["past_due"]])("also cancels a %s subscription (Stripe would still charge it)", async (status) => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();
        await createSubscription({ user, status });
        stripe.subscriptionsCancel.mockResolvedValue({} as any);

        await users.deleteUser(user._id.toString(), asRequester(admin));

        expect(stripe.subscriptionsCancel).toHaveBeenCalledOnce();
    });

    it("doesn't call Stripe when the subscription is already over", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();
        await createSubscription({ user, status: "canceled" });

        await users.deleteUser(user._id.toString(), asRequester(admin));

        // mockStripe() throws on any call nobody answered, so reaching here proves Stripe wasn't called.
        expect(stripe.subscriptionsCancel).not.toHaveBeenCalled();
        expect(await Subscription.countDocuments({ user: user._id })).toBe(0);
        expect(await User.findById(user._id)).toBeNull();
    });

    it("keeps the user when Stripe can't cancel, so they aren't left paying for a deleted account", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();
        await createComment({ user });
        await createSubscription({ user, plan: "BASIC" });
        stripe.subscriptionsCancel.mockRejectedValue(new Error("Stripe is down"));

        await expect(users.deleteUser(user._id.toString(), asRequester(admin))).rejects.toThrow();

        expect(await User.findById(user._id)).not.toBeNull();
        expect(await Subscription.countDocuments({ user: user._id })).toBe(1);
        expect(await Comment.countDocuments({ userId: user._id })).toBe(1);
    });

    it("treats a subscription Stripe no longer knows as already cancelled", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();
        await createSubscription({ user });
        stripe.subscriptionsCancel.mockRejectedValue(
            Object.assign(new Error("No such subscription"), { code: "resource_missing" }),
        );

        await users.deleteUser(user._id.toString(), asRequester(admin));

        expect(await User.findById(user._id)).toBeNull();
    });

    it("logs who did it: the admin, not the deleted user", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser({ username: "karim" });

        await users.deleteUser(user._id.toString(), asRequester(admin));

        const activity = await Activity.findOne({ action: "DELETED_ACCOUNT" });
        expect(activity?.user.toString()).toBe(admin._id.toString());
        expect(activity?.targetId?.toString()).toBe(user._id.toString());
        expect(activity?.details?.message).toBe("Admin deleted user karim");
    });

    it("refuses to delete an admin (403)", async () => {
        const admin = await createUser({ isAdmin: true });
        const otherAdmin = await createUser({ isAdmin: true });

        const error = await errorFrom(() => users.deleteUser(otherAdmin._id.toString(), asRequester(admin)));

        expect(error.status).toBe(403);
        expect(error.message).toBe("Cannot delete an admin");
        expect(await User.findById(otherAdmin._id)).not.toBeNull();
    });

    it("refuses to let an admin delete themselves", async () => {
        const admin = await createUser({ isAdmin: true });

        const error = await errorFrom(() => users.deleteUser(admin._id.toString(), asRequester(admin)));

        expect(error.status).toBe(403);
        expect(await User.findById(admin._id)).not.toBeNull();
    });

    it("refuses a non-admin with 403, and deletes nothing", async () => {
        const user = await createUser();
        const victim = await createUser();

        const error = await errorFrom(() => users.deleteUser(victim._id.toString(), asRequester(user)));

        expect(error.status).toBe(403);
        expect(await User.findById(victim._id)).not.toBeNull();
    });

    it("gives 404 for a user that doesn't exist", async () => {
        const admin = await createUser({ isAdmin: true });

        const error = await errorFrom(() => users.deleteUser(unknownId(), asRequester(admin)));

        expect(error.status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("listUsers", () => {
    const page1 = { page: 1, limit: 10 };
    const names = (result: { users: { username: string }[] }) => result.users.map((u) => u.username).sort();

    it("returns users without their passwords", async () => {
        await createUser();

        const result = await users.listUsers(page1);
        const json = JSON.parse(JSON.stringify(result.users));

        expect(json).toHaveLength(1);
        expect(json[0]).not.toHaveProperty("password");
    });

    it("searches usernames, ignoring case", async () => {
        await createUser({ username: "Mohamed" });
        await createUser({ username: "ahmed_ali" });
        await createUser({ username: "sara" });

        const result = await users.listUsers({ ...page1, search: "MED" });

        expect(names(result)).toEqual(["Mohamed", "ahmed_ali"]);
    });

    it("matches regex characters in the search literally", async () => {
        await createUser({ username: "a.b" });
        await createUser({ username: "axb" });

        const result = await users.listUsers({ ...page1, search: "a.b" });

        expect(names(result)).toEqual(["a.b"]);
    });

    it("doesn't crash on a search that isn't valid regex", async () => {
        await createUser({ username: "chef(1)" });

        const result = await users.listUsers({ ...page1, search: "(" });

        expect(names(result)).toEqual(["chef(1)"]);
    });

    it("ignores a search that isn't a string (?search=a&search=b)", async () => {
        await createUser();
        await createUser();

        const result = await users.listUsers({ ...page1, search: ["a", "b"] });

        expect(result.total).toBe(2);
    });

    it.each([
        ["admin", ["boss"]],
        ["user", ["normal"]],
    ])("filters by role=%s", async (role, expected) => {
        await createUser({ username: "boss", isAdmin: true });
        await createUser({ username: "normal" });

        expect(names(await users.listUsers({ ...page1, role }))).toEqual(expected);
    });

    it.each([
        ["banned", ["banned"]],
        ["active", ["new", "ok"]],
        ["verified", ["banned", "ok"]],
        ["unverified", ["new"]],
    ])("filters by status=%s", async (status, expected) => {
        await createUser({ username: "ok" });
        await createUser({ username: "banned", isBanned: true });
        await createUser({ username: "new", isVerified: false });

        expect(names(await users.listUsers({ ...page1, status }))).toEqual(expected);
    });

    it("ignores an unknown role or status instead of returning nothing", async () => {
        await createUser();

        const result = await users.listUsers({ ...page1, role: "superhero", status: "sleepy" });

        expect(result.total).toBe(1);
    });

    it("pages through the results", async () => {
        for (let i = 0; i < 5; i++) await createUser();

        const first = await users.listUsers({ page: 1, limit: 2 });
        const last = await users.listUsers({ page: 3, limit: 2 });

        expect(first).toMatchObject({ page: 1, limit: 2, total: 5, totalPages: 3 });
        expect(first.users).toHaveLength(2);
        expect(last.users).toHaveLength(1);
    });

    it("counts only the users that match the filters", async () => {
        await createUser({ isBanned: true });
        await createUser();
        await createUser();

        const result = await users.listUsers({ ...page1, status: "banned" });

        expect(result.total).toBe(1);
        expect(result.totalPages).toBe(1);
    });
});

// ---------------------------------------------------------------------------

describe("toggleBan", () => {
    it("bans a user, then lifts the ban", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();

        expect(await users.toggleBan(user._id.toString(), admin._id.toString())).toBe(true);
        expect((await User.findById(user._id))?.isBanned).toBe(true);

        expect(await users.toggleBan(user._id.toString(), admin._id.toString())).toBe(false);
        expect((await User.findById(user._id))?.isBanned).toBe(false);
    });

    it("logs each change against the admin who made it", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser({ username: "spammer" });

        await users.toggleBan(user._id.toString(), admin._id.toString());
        await users.toggleBan(user._id.toString(), admin._id.toString());

        const log = await Activity.find().sort({ createdAt: 1, _id: 1 });
        expect(log.map((a) => a.action)).toEqual(["BANNED_USER", "UNBANNED_USER"]);
        expect(log[0].user.toString()).toBe(admin._id.toString());
        expect(log[0].targetId?.toString()).toBe(user._id.toString());
        expect(log[0].details?.message).toBe("Admin banned user spammer");
    });

    it("refuses to ban an admin (403)", async () => {
        const admin = await createUser({ isAdmin: true });
        const otherAdmin = await createUser({ isAdmin: true });

        const error = await errorFrom(() => users.toggleBan(otherAdmin._id.toString(), admin._id.toString()));

        expect(error.status).toBe(403);
        expect((await User.findById(otherAdmin._id))?.isBanned).toBe(false);
    });

    it("gives 404 for a user that doesn't exist", async () => {
        const admin = await createUser({ isAdmin: true });

        const error = await errorFrom(() => users.toggleBan(unknownId(), admin._id.toString()));

        expect(error.status).toBe(404);
    });
});
