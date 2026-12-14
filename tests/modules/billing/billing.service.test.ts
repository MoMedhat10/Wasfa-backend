/**
 * The billing service, against a real (in-memory) database. Every Stripe call is a spy
 * (helpers/mocks): nothing here reaches Stripe.
 */
import "../../helpers/mocks";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Types } from "mongoose";
import type Stripe from "stripe";
import User from "@modules/users/user.model";
import Subscription from "@modules/billing/subscription.model";
import * as billing from "@modules/billing/billing.service";
import { HttpError } from "@shared/errors/HttpError";
import { useTestDb } from "../../helpers/db";
import { mockStripe } from "../../helpers/mocks";
import { createRecipe, createSubscription, createUser } from "../../helpers/factories";

useTestDb();

const BASIC = process.env.STRIPE_BASIC_PLAN_PRICE_ID!;
const PRO = process.env.STRIPE_PRO_PLAN_PRICE_ID!;

async function errorFrom(fn: () => Promise<unknown>): Promise<HttpError> {
    try {
        await fn();
    } catch (error) {
        if (error instanceof HttpError) return error;
        throw error;
    }
    throw new Error("expected an HttpError to be thrown");
}

/** Unix seconds, as Stripe sends dates. */
const seconds = (date: string) => Math.floor(new Date(date).getTime() / 1000);

/** A Stripe subscription object, shaped like the current API version sends it. */
function stripeSubscription(overrides: Record<string, unknown> = {}, item: Record<string, unknown> = {}) {
    return {
        id: "sub_123",
        object: "subscription",
        status: "active",
        metadata: {},
        start_date: seconds("2026-01-01"),
        cancel_at_period_end: false,
        cancel_at: null,
        items: {
            data: [{
                id: "si_123",
                price: { id: BASIC },
                current_period_start: seconds("2026-03-01"),
                current_period_end: seconds("2026-04-01"),
                ...item,
            }],
        },
        ...overrides,
    };
}

/** A webhook event as handleStripeEvent receives it after the signature check. */
const event = (type: string, object: unknown) => ({ type, data: { object } }) as unknown as Stripe.Event;

let stripe: ReturnType<typeof mockStripe>;
beforeEach(() => {
    stripe = mockStripe();
});
// Some tests change CLIENT_DOMAIN or the portal configuration; put them back even if a test fails.
afterEach(() => {
    vi.unstubAllEnvs();
});

// ---------------------------------------------------------------------------

describe("listStripePrices", () => {
    it("asks Stripe for the active prices only", async () => {
        stripe.pricesList.mockResolvedValue({ data: [] } as any);

        await billing.listStripePrices();

        expect(stripe.pricesList).toHaveBeenCalledWith({ active: true });
    });
});

// ---------------------------------------------------------------------------

describe("getOrCreateStripeCustomer", () => {
    it("creates a Stripe customer the first time, and remembers its id", async () => {
        const user = await createUser({ email: "mona@example.com" });
        stripe.customersCreate.mockResolvedValue({ id: "cus_new" } as any);

        const id = await billing.getOrCreateStripeCustomer(user._id.toString());

        expect(id).toBe("cus_new");
        expect(stripe.customersCreate).toHaveBeenCalledWith({
            email: "mona@example.com",
            metadata: { userId: user._id.toString() },
        });
        expect((await User.findById(user._id))?.stripeCustomerId).toBe("cus_new");
    });

    it("reuses the customer it already has, without calling Stripe", async () => {
        const user = await createUser({ stripeCustomerId: "cus_existing" });

        expect(await billing.getOrCreateStripeCustomer(user._id.toString())).toBe("cus_existing");
        expect(stripe.customersCreate).not.toHaveBeenCalled();
    });

    it("gives 404 (not a 500) for a user that doesn't exist", async () => {
        const error = await errorFrom(() => billing.getOrCreateStripeCustomer(new Types.ObjectId().toString()));

        expect(error.status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("createCheckoutSession", () => {
    it("starts a subscription checkout for one of our plans, and returns Stripe's URL", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        stripe.checkoutSessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" } as any);

        const url = await billing.createCheckoutSession(user._id.toString(), PRO);

        expect(url).toBe("https://checkout.stripe.test/s");
        expect(stripe.checkoutSessionsCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                mode: "subscription",
                customer: "cus_1",
                line_items: [{ price: PRO, quantity: 1 }],
                // The webhook reads the user from the subscription's metadata.
                subscription_data: { metadata: { userId: user._id.toString() } },
                success_url: "http://localhost:5173/success?session_id={CHECKOUT_SESSION_ID}",
                cancel_url: "http://localhost:5173/cancel",
            }),
        );
    });

    it("builds the return links from the first CLIENT_DOMAIN when it lists several", async () => {
        vi.stubEnv("CLIENT_DOMAIN", "https://wasfa.app/, https://preview.wasfa.app");
        const user = await createUser({ stripeCustomerId: "cus_1" });
        stripe.checkoutSessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" } as any);

        await billing.createCheckoutSession(user._id.toString(), BASIC);

        const params = stripe.checkoutSessionsCreate.mock.calls[0][0] as Stripe.Checkout.SessionCreateParams;
        expect(params.success_url).toBe("https://wasfa.app/success?session_id={CHECKOUT_SESSION_ID}");
        expect(params.cancel_url).toBe("https://wasfa.app/cancel");
    });

    it("answers 400 without a price", async () => {
        const user = await createUser();

        expect((await errorFrom(() => billing.createCheckoutSession(user._id.toString(), ""))).status).toBe(400);
    });

    it("answers 400 for a price that isn't one of our plans", async () => {
        const user = await createUser();

        const error = await errorFrom(() => billing.createCheckoutSession(user._id.toString(), "price_cheap_hack"));

        expect(error.status).toBe(400);
        expect(error.message).toBe("Unknown plan");
        expect(stripe.checkoutSessionsCreate).not.toHaveBeenCalled();
    });

    it.each([["active"], ["past_due"], ["trialing"]])(
        "answers 409 while a %s subscription exists, so nobody pays twice",
        async (status) => {
            const user = await createUser();
            await createSubscription({ user, status });

            const error = await errorFrom(() => billing.createCheckoutSession(user._id.toString(), PRO));

            expect(error.status).toBe(409);
            expect(stripe.checkoutSessionsCreate).not.toHaveBeenCalled();
        },
    );

    it("lets a user whose subscription was cancelled subscribe again", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        await createSubscription({ user, status: "canceled" });
        stripe.checkoutSessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" } as any);

        expect(await billing.createCheckoutSession(user._id.toString(), BASIC)).toBe("https://checkout.stripe.test/s");
    });
});

// ---------------------------------------------------------------------------

describe("createPortalSession", () => {
    beforeEach(() => {
        stripe.billingPortalSessionsCreate.mockResolvedValue({ url: "https://billing.stripe.test/p" } as any);
    });

    /** The params Stripe's portal was opened with. */
    const portalParams = () => stripe.billingPortalSessionsCreate.mock.calls[0][0] as Stripe.BillingPortal.SessionCreateParams;

    it("opens the portal home for the user's customer, and returns its URL", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });

        const url = await billing.createPortalSession(user._id.toString(), {});

        expect(url).toBe("https://billing.stripe.test/p");
        expect(portalParams()).toMatchObject({ customer: "cus_1", return_url: "http://localhost:5173/" });
        expect(portalParams()).not.toHaveProperty("flow_data");
    });

    it.each([
        ["plans", "http://localhost:5173/plans"],
        ["profile", "http://localhost:5173/profile"],
        ["https://evil.example", "http://localhost:5173/"],
    ])("return=%s sends the user back to %s", async (back, expected) => {
        const user = await createUser({ stripeCustomerId: "cus_1" });

        await billing.createPortalSession(user._id.toString(), { return: back });

        expect(portalParams().return_url).toBe(expected);
    });

    it("uses the first CLIENT_DOMAIN when it lists several", async () => {
        vi.stubEnv("CLIENT_DOMAIN", "https://wasfa.app,https://preview.wasfa.app");
        const user = await createUser({ stripeCustomerId: "cus_1" });

        await billing.createPortalSession(user._id.toString(), { return: "plans" });

        expect(portalParams().return_url).toBe("https://wasfa.app/plans");
    });

    it("plan=FREE opens Stripe's cancel screen for a live subscription", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        const subscription = await createSubscription({ user });

        await billing.createPortalSession(user._id.toString(), { plan: "free", return: "plans" });

        expect(portalParams().flow_data).toEqual({
            type: "subscription_cancel",
            subscription_cancel: { subscription: subscription.stripeSubscriptionId },
            after_completion: { type: "redirect", redirect: { return_url: "http://localhost:5173/plans" } },
        });
    });

    it("plan=PRO opens Stripe's confirm screen for switching a BASIC subscription", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        const subscription = await createSubscription({ user, plan: "BASIC" });
        stripe.subscriptionsRetrieve.mockResolvedValue(
            stripeSubscription({ id: subscription.stripeSubscriptionId }, { id: "si_basic", price: { id: BASIC } }) as any,
        );

        await billing.createPortalSession(user._id.toString(), { plan: "PRO" });

        expect(stripe.subscriptionsRetrieve).toHaveBeenCalledWith(subscription.stripeSubscriptionId);
        expect(portalParams().flow_data).toMatchObject({
            type: "subscription_update_confirm",
            subscription_update_confirm: {
                subscription: subscription.stripeSubscriptionId,
                items: [{ id: "si_basic", price: PRO, quantity: 1 }],
            },
        });
    });

    it("opens the portal home when the user asks for the plan they already have", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        await createSubscription({ user, plan: "PRO" });
        stripe.subscriptionsRetrieve.mockResolvedValue(stripeSubscription({}, { price: { id: PRO } }) as any);

        await billing.createPortalSession(user._id.toString(), { plan: "PRO" });

        expect(portalParams()).not.toHaveProperty("flow_data");
    });

    it("opens the portal home for a subscription already set to end (Stripe would reject a switch)", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        const subscription = await createSubscription({ user });
        await Subscription.findByIdAndUpdate(subscription._id, { cancelAtPeriodEnd: true });

        await billing.createPortalSession(user._id.toString(), { plan: "FREE" });

        expect(portalParams()).not.toHaveProperty("flow_data");
        expect(stripe.subscriptionsRetrieve).not.toHaveBeenCalled();
    });

    it("opens the portal home for a plan switch without a live subscription", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        await createSubscription({ user, status: "canceled" });

        await billing.createPortalSession(user._id.toString(), { plan: "PRO" });

        expect(portalParams()).not.toHaveProperty("flow_data");
    });

    it("uses the portal configuration from STRIPE_PORTAL_CONFIGURATION_ID when it's set", async () => {
        vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID", "bpc_123");
        const user = await createUser({ stripeCustomerId: "cus_1" });

        await billing.createPortalSession(user._id.toString(), {});

        expect(portalParams().configuration).toBe("bpc_123");
    });
});

// ---------------------------------------------------------------------------

describe("handleStripeEvent", () => {
    describe("checkout.session.completed", () => {
        it("stores the new subscription, read fresh from Stripe, and links it to the user", async () => {
            const user = await createUser();
            stripe.subscriptionsRetrieve.mockResolvedValue(
                stripeSubscription({ metadata: { userId: user._id.toString() } }, { price: { id: PRO } }) as any,
            );

            await billing.handleStripeEvent(event("checkout.session.completed", { subscription: "sub_123", customer: "cus_1" }));

            const subscription = await Subscription.findOne({ stripeSubscriptionId: "sub_123" });
            expect(subscription).toMatchObject({ stripePriceId: PRO, status: "active", cancelAtPeriodEnd: false });
            expect(subscription?.user.toString()).toBe(user._id.toString());
            expect(subscription?.currentPeriodStart).toEqual(new Date("2026-03-01"));
            expect(subscription?.currentPeriodEnd).toEqual(new Date("2026-04-01"));
            expect((await User.findById(user._id))?.subscription?.toString()).toBe(subscription?._id.toString());
        });

        it("doesn't create a second record when Stripe sends the event twice", async () => {
            const user = await createUser();
            stripe.subscriptionsRetrieve.mockResolvedValue(
                stripeSubscription({ metadata: { userId: user._id.toString() } }) as any,
            );
            const completed = event("checkout.session.completed", { subscription: "sub_123", customer: "cus_1" });

            await billing.handleStripeEvent(completed);
            await billing.handleStripeEvent(completed);

            expect(await Subscription.countDocuments()).toBe(1);
        });

        it("ignores a session without a subscription (e.g. a one-off payment)", async () => {
            await billing.handleStripeEvent(event("checkout.session.completed", { subscription: null, customer: "cus_1" }));

            expect(stripe.subscriptionsRetrieve).not.toHaveBeenCalled();
            expect(await Subscription.countDocuments()).toBe(0);
        });

        it("ignores a subscription that doesn't say which user it is for", async () => {
            stripe.subscriptionsRetrieve.mockResolvedValue(stripeSubscription({ metadata: {} }) as any);

            await billing.handleStripeEvent(event("checkout.session.completed", { subscription: "sub_123", customer: "cus_1" }));

            expect(await Subscription.countDocuments()).toBe(0);
        });
    });

    describe("customer.subscription.updated", () => {
        it("follows a plan switch, a new period, and a status change", async () => {
            const user = await createUser();
            const subscription = await createSubscription({ user, plan: "BASIC" });

            await billing.handleStripeEvent(event(
                "customer.subscription.updated",
                stripeSubscription(
                    { id: subscription.stripeSubscriptionId, status: "past_due" },
                    { price: { id: PRO }, current_period_end: seconds("2026-05-01") },
                ),
            ));

            const updated = await Subscription.findById(subscription._id);
            expect(updated).toMatchObject({ stripePriceId: PRO, status: "past_due" });
            expect(updated?.currentPeriodEnd).toEqual(new Date("2026-05-01"));
        });

        it.each([
            ["cancel_at_period_end", { cancel_at_period_end: true }],
            ["a cancel_at date (how the portal records it now)", { cancel_at: seconds("2026-04-01") }],
        ])("records that the plan is ending, from %s", async (_how, fields) => {
            const user = await createUser();
            const subscription = await createSubscription({ user });

            await billing.handleStripeEvent(event(
                "customer.subscription.updated",
                stripeSubscription({ id: subscription.stripeSubscriptionId, ...fields }),
            ));

            expect((await Subscription.findById(subscription._id))?.cancelAtPeriodEnd).toBe(true);
        });

        it("does nothing for a subscription it doesn't know", async () => {
            await billing.handleStripeEvent(event("customer.subscription.updated", stripeSubscription({ id: "sub_unknown" })));

            expect(await Subscription.countDocuments()).toBe(0);
        });
    });

    describe("customer.subscription.deleted", () => {
        it("marks the subscription cancelled and empties the user's favourites (a FREE plan keeps none)", async () => {
            const user = await createUser();
            const subscription = await createSubscription({ user });
            const recipe = await createRecipe();
            await User.findByIdAndUpdate(user._id, { favoriteRecipes: [recipe._id] });

            await billing.handleStripeEvent(event(
                "customer.subscription.deleted",
                stripeSubscription({ id: subscription.stripeSubscriptionId, status: "canceled" }),
            ));

            expect((await Subscription.findById(subscription._id))?.status).toBe("canceled");
            expect((await User.findById(user._id))?.favoriteRecipes).toHaveLength(0);
        });

        it("touches nobody's favourites for a subscription it doesn't know", async () => {
            const bystander = await createUser();
            const recipe = await createRecipe();
            await User.findByIdAndUpdate(bystander._id, { favoriteRecipes: [recipe._id] });

            await billing.handleStripeEvent(event("customer.subscription.deleted", stripeSubscription({ id: "sub_unknown" })));

            expect((await User.findById(bystander._id))?.favoriteRecipes).toHaveLength(1);
        });
    });

    it("ignores event types it doesn't handle", async () => {
        const user = await createUser();
        await createSubscription({ user });

        await billing.handleStripeEvent(event("invoice.paid", { id: "in_1" }));

        expect((await Subscription.findOne())?.status).toBe("active");
    });
});
