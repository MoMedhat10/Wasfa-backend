/**
 * Smoke test for the test helpers themselves: if these fail, every DB test would fail
 * for the same reason, so this file tells you the setup is broken, not your feature.
 */
import "./mocks";
import { describe, it, expect } from "vitest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "@modules/users/user.model";
import { sendEmail } from "@modules/email/email.client";
import { cloudinaryUploadImage } from "@shared/integrations/cloudinary";
import { useTestDb } from "./db";
import { createUser, createRecipe, createComment, createSubscription, TEST_PASSWORD } from "./factories";
import { authHeader, tokenFor } from "./auth";
import { mockStripe } from "./mocks";
import { listStripePrices } from "@modules/billing/billing.service";
import request from "supertest";
import app from "../../src/app";

useTestDb();

describe("useTestDb", () => {
    it("connects Mongoose to the in-memory server, never the real database", () => {
        expect(mongoose.connection.readyState).toBe(1); // 1 = connected
        expect(mongoose.connection.host).toBe("127.0.0.1");
    });

    it("saves a user and reads it back", async () => {
        const created = await createUser({ username: "mo_medhat" });
        const found = await User.findById(created._id);
        expect(found?.username).toBe("mo_medhat");
    });

    it("starts every test with an empty database", async () => {
        // The previous test created a user; afterEach must have deleted it.
        expect(await User.countDocuments()).toBe(0);
    });

    it("builds the unique index on email", async () => {
        await createUser({ email: "same@example.com" });
        await expect(createUser({ email: "same@example.com" })).rejects.toThrow(/duplicate key/);
    });
});

describe("factories", () => {
    it("createUser stores a hashed password that matches TEST_PASSWORD", async () => {
        const user = await createUser();
        expect(user.password).not.toBe(TEST_PASSWORD);
        expect(await bcrypt.compare(TEST_PASSWORD, user.password!)).toBe(true);
        expect(user.isVerified).toBe(true);
        expect(user.isAdmin).toBe(false);
    });

    it("createUser({ plan }) links an active subscription with that plan's price", async () => {
        const user = await createUser({ plan: "PRO" });
        const populated = await User.findById(user._id).populate<{ subscription: { status: string; stripePriceId: string } }>("subscription");
        expect(populated?.subscription.status).toBe("active");
        expect(populated?.subscription.stripePriceId).toBe("price_test_pro");
    });

    it("createSubscription accepts any status", async () => {
        const user = await createUser();
        const subscription = await createSubscription({ user, status: "canceled" });
        expect(subscription.status).toBe("canceled");
    });

    it("createComment creates its own author and recipe when none are given", async () => {
        const comment = await createComment({ rating: 4 });
        expect(comment.rating).toBe(4);
        expect(await User.exists({ _id: comment.userId })).toBeTruthy();
    });

    it("createRecipe applies overrides", async () => {
        const recipe = await createRecipe({ premium: true, cookTime: 61 });
        expect(recipe.premium).toBe(true);
        expect(recipe.cookTime).toBe(61);
    });
});

describe("auth helper", () => {
    it("makes a token the app's secret accepts, carrying the user's flags", async () => {
        const admin = await createUser({ isAdmin: true });
        const payload = jwt.verify(tokenFor(admin), "test-secret") as { _id: string; isAdmin: boolean };
        expect(payload._id).toBe(admin._id.toString());
        expect(payload.isAdmin).toBe(true);
        expect(authHeader(admin).Authorization).toMatch(/^Bearer /);
    });
});

describe("mocks", () => {
    it("replaces sendEmail with a fake that resolves", async () => {
        await expect(sendEmail({ userEmail: "a@b.c", subject: "s", htmlContent: "<p/>" })).resolves.toBeUndefined();
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("clears mock calls between tests but keeps the default answers", async () => {
        expect(sendEmail).not.toHaveBeenCalled();
        const image = await cloudinaryUploadImage("/tmp/images/123.png");
        expect(image).toEqual({ secure_url: "https://res.cloudinary.test/123.png", public_id: "test/123.png" });
    });

    it("mockStripe() fails loudly when a Stripe method has no answer", async () => {
        mockStripe();
        await expect(listStripePrices()).rejects.toThrow("Stripe prices.list was called but the test gave it no answer");
    });

    it("mockStripe() spies can be given an answer", async () => {
        const stripe = mockStripe();
        stripe.pricesList.mockResolvedValue({ data: [{ id: "price_test_basic" }] } as any);
        const prices = await listStripePrices();
        expect(prices.data[0].id).toBe("price_test_basic");
        expect(stripe.pricesList).toHaveBeenCalledWith({ active: true });
    });
});

describe("all together: a real request through the app to a database route", () => {
    it("GET /api/profile/:id returns the logged-in user's own profile, without the password", async () => {
        const user = await createUser({ username: "mo_medhat" });

        const res = await request(app).get(`/api/profile/${user._id}`).set(authHeader(user));

        expect(res.status).toBe(200);
        expect(res.body.username).toBe("mo_medhat");
        expect(res.body.password).toBeUndefined();
    });
});
