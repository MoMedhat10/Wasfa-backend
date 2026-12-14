/**
 * The billing routes and the Stripe webhook, through the whole app.
 *
 * The webhook tests send really signed payloads: Stripe's SDK signs them with the test
 * STRIPE_WEBHOOK_SECRET (no network), so the app's real signature check runs.
 */
import "../../helpers/mocks";
import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import Subscription from "@modules/billing/subscription.model";
import { stripe as stripeClient } from "@modules/billing/stripe.client";
import { useTestDb } from "../../helpers/db";
import { authHeader } from "../../helpers/auth";
import { mockStripe } from "../../helpers/mocks";
import { createSubscription, createUser } from "../../helpers/factories";

useTestDb();

const PRO = process.env.STRIPE_PRO_PLAN_PRICE_ID!;

let stripe: ReturnType<typeof mockStripe>;
beforeEach(() => {
    stripe = mockStripe();
});

/** A webhook request whose body is `payload`, signed with `secret`. */
function webhook(payload: string, secret = process.env.STRIPE_WEBHOOK_SECRET!) {
    const signature = stripeClient.webhooks.generateTestHeaderString({ payload, secret });
    return request(app)
        .post("/api/webhooks/stripe")
        .set("Content-Type", "application/json")
        .set("Stripe-Signature", signature)
        .send(payload);
}

/** A customer.subscription.updated event that moves `stripeSubscriptionId` to PRO, past_due. */
const updatedEvent = (stripeSubscriptionId: string) =>
    JSON.stringify({
        id: "evt_1",
        object: "event",
        type: "customer.subscription.updated",
        data: {
            object: {
                id: stripeSubscriptionId,
                object: "subscription",
                status: "past_due",
                start_date: 1767225600,
                cancel_at_period_end: false,
                cancel_at: null,
                items: { data: [{ id: "si_1", price: { id: PRO }, current_period_start: 1772323200, current_period_end: 1775001600 }] },
            },
        },
    });

// ---------------------------------------------------------------------------

describe("POST /api/webhooks/stripe", () => {
    it("accepts a correctly signed event and applies it", async () => {
        const user = await createUser();
        const subscription = await createSubscription({ user, plan: "BASIC" });

        const res = await webhook(updatedEvent(subscription.stripeSubscriptionId));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ received: true });
        expect(await Subscription.findById(subscription._id)).toMatchObject({ stripePriceId: PRO, status: "past_due" });
    });

    it("answers 400 and changes nothing when the body was altered after signing", async () => {
        const user = await createUser();
        const subscription = await createSubscription({ user, plan: "BASIC" });
        const payload = updatedEvent(subscription.stripeSubscriptionId);
        const signature = stripeClient.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });

        const res = await request(app)
            .post("/api/webhooks/stripe")
            .set("Content-Type", "application/json")
            .set("Stripe-Signature", signature)
            .send(payload.replace("past_due", "active"));

        expect(res.status).toBe(400);
        expect((await Subscription.findById(subscription._id))?.stripePriceId).not.toBe(PRO);
    });

    it("answers 400 for an event signed with another secret", async () => {
        const res = await webhook(updatedEvent("sub_1"), "whsec_someone_else");

        expect(res.status).toBe(400);
    });

    it("answers 400 without a signature", async () => {
        const res = await request(app)
            .post("/api/webhooks/stripe")
            .set("Content-Type", "application/json")
            .send(updatedEvent("sub_1"));

        expect(res.status).toBe(400);
        expect(res.text).toBe("Missing signature");
    });

    it("answers 500 when applying the event fails, so Stripe retries it later", async () => {
        // checkout.session.completed fetches the subscription; make that fail.
        stripe.subscriptionsRetrieve.mockRejectedValue(new Error("Stripe is down"));
        const payload = JSON.stringify({
            id: "evt_2",
            object: "event",
            type: "checkout.session.completed",
            data: { object: { id: "cs_1", object: "checkout.session", subscription: "sub_1", customer: "cus_1" } },
        });

        const res = await webhook(payload);

        expect(res.status).toBe(500);
    });
});

// ---------------------------------------------------------------------------

describe("GET /api/payments/prices", () => {
    it("lists the prices for anyone", async () => {
        stripe.pricesList.mockResolvedValue({ object: "list", data: [{ id: PRO }] } as any);

        const res = await request(app).get("/api/payments/prices");

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual([{ id: PRO }]);
    });
});

describe("POST /api/payments/checkout-session", () => {
    it("returns the checkout URL for a logged-in user", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        stripe.checkoutSessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" } as any);

        const res = await request(app).post("/api/payments/checkout-session").set(authHeader(user)).send({ priceId: PRO });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ url: "https://checkout.stripe.test/s" });
    });

    it("answers 401 without a token", async () => {
        const res = await request(app).post("/api/payments/checkout-session").send({ priceId: PRO });

        expect(res.status).toBe(401);
    });

    it("answers 400 for a price that isn't one of our plans", async () => {
        const user = await createUser();

        const res = await request(app).post("/api/payments/checkout-session").set(authHeader(user)).send({ priceId: "price_x" });

        expect(res.status).toBe(400);
    });

    it("answers 409 for a user who already has a live subscription", async () => {
        const user = await createUser({ plan: "BASIC" });

        const res = await request(app).post("/api/payments/checkout-session").set(authHeader(user)).send({ priceId: PRO });

        expect(res.status).toBe(409);
    });
});

describe("GET /api/payments/create-portal-session", () => {
    it("returns the billing portal URL for a logged-in user", async () => {
        const user = await createUser({ stripeCustomerId: "cus_1" });
        stripe.billingPortalSessionsCreate.mockResolvedValue({ url: "https://billing.stripe.test/p" } as any);

        const res = await request(app).get("/api/payments/create-portal-session?return=plans").set(authHeader(user));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ url: "https://billing.stripe.test/p" });
    });

    it("answers 401 without a token", async () => {
        expect((await request(app).get("/api/payments/create-portal-session")).status).toBe(401);
    });

    it("answers 404 (not 500) when the user behind the token no longer exists", async () => {
        const user = await createUser();
        const headers = authHeader(user);
        await user.deleteOne();

        const res = await request(app).get("/api/payments/create-portal-session").set(headers);

        expect(res.status).toBe(404);
    });
});
