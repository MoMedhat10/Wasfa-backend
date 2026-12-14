/**
 * Which plan a user is on, and who may open premium recipes, against a real (in-memory) database.
 * Only an "active" subscription counts: a failed renewal (past_due) drops to FREE until Stripe
 * collects, the same rule the frontend applies.
 */
import { describe, it, expect } from "vitest";
import { Types } from "mongoose";
import { canOpenPremium, getCurrentSubscription, getUserPlan } from "@modules/billing/plans";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { createSubscription, createUser } from "../../helpers/factories";

useTestDb();

const asRequester = (user: { _id: Types.ObjectId; isAdmin?: boolean }) => ({
    _id: user._id.toString(),
    isAdmin: user.isAdmin ?? false,
});

describe("getUserPlan", () => {
    it("is FREE without a subscription", async () => {
        const user = await createUser();

        expect(await getUserPlan(user._id.toString())).toBe("FREE");
    });

    it.each([["BASIC"], ["PRO"]] as const)("is %s for an active subscription to that price", async (plan) => {
        const user = await createUser({ plan });

        expect(await getUserPlan(user._id.toString())).toBe(plan);
    });

    it.each([["past_due"], ["canceled"], ["unpaid"], ["incomplete"]])("is FREE when the subscription is %s", async (status) => {
        const user = await createUser();
        await createSubscription({ user, plan: "PRO", status });

        expect(await getUserPlan(user._id.toString())).toBe("FREE");
    });

    it("is FREE for an active subscription to a price that isn't one of our plans", async () => {
        const user = await createUser();
        await createSubscription({ user, stripePriceId: "price_something_else" });

        expect(await getUserPlan(user._id.toString())).toBe("FREE");
    });

    it("gives 404 (not a 500) for a user that doesn't exist", async () => {
        const error = await getUserPlan(new Types.ObjectId().toString()).catch((e) => e);

        expect(error).toBeInstanceOf(HttpError);
        expect(error.status).toBe(404);
    });
});

describe("canOpenPremium", () => {
    it("is false for an anonymous visitor", async () => {
        expect(await canOpenPremium(undefined)).toBe(false);
    });

    it("is true for an admin, even without a subscription", async () => {
        const admin = await createUser({ isAdmin: true });

        expect(await canOpenPremium(asRequester(admin))).toBe(true);
    });

    it("is true for an active subscriber on either plan", async () => {
        const basic = await createUser({ plan: "BASIC" });
        const pro = await createUser({ plan: "PRO" });

        expect(await canOpenPremium(asRequester(basic))).toBe(true);
        expect(await canOpenPremium(asRequester(pro))).toBe(true);
    });

    it.each([["past_due"], ["canceled"]])("is false when the subscription is %s", async (status) => {
        const user = await createUser();
        await createSubscription({ user, status });

        expect(await canOpenPremium(asRequester(user))).toBe(false);
    });

    it("is false for a FREE user, and for a user that no longer exists", async () => {
        const user = await createUser();

        expect(await canOpenPremium(asRequester(user))).toBe(false);
        expect(await canOpenPremium({ _id: new Types.ObjectId().toString(), isAdmin: false })).toBe(false);
    });
});

describe("getCurrentSubscription", () => {
    it("returns the user's subscription with only the fields asked for", async () => {
        const user = await createUser();
        const subscription = await createSubscription({ user, status: "past_due" });

        const found = await getCurrentSubscription(user._id.toString(), "status");

        expect(found?._id.toString()).toBe(subscription._id.toString());
        expect(found?.status).toBe("past_due");
        expect(found?.stripePriceId).toBeUndefined();
    });

    it("is null without a subscription, or without a user", async () => {
        const user = await createUser();

        expect(await getCurrentSubscription(user._id.toString(), "status")).toBeNull();
        expect(await getCurrentSubscription(undefined, "status")).toBeNull();
    });
});
