/**
 * The /api/password routes through the whole app. The rules themselves are tested in
 * password.service.test.ts; here: status codes, messages, validation wiring.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import app from "../../../src/app";
import User from "@modules/users/user.model";
import { issueToken } from "@modules/verification/verificationToken.service";
import { sendEmail } from "@modules/email/email.client";
import { useTestDb } from "../../helpers/db";
import { createUser, TEST_PASSWORD } from "../../helpers/factories";

useTestDb();

const NEW_PASSWORD = "N3w-Passw0rd!";

describe("POST /api/password/reset-link", () => {
    it("answers 200 and emails the link for a known email", async () => {
        await createUser({ email: "mo@example.com" });

        const res = await request(app).post("/api/password/reset-link").send({ email: "mo@example.com" });

        expect(res.status).toBe(200);
        expect(res.body.message).toBe("Reset password link sent successfully!");
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("answers exactly the same for an unknown email, without sending anything", async () => {
        const res = await request(app).post("/api/password/reset-link").send({ email: "nobody@example.com" });

        expect(res.status).toBe(200);
        expect(res.body.message).toBe("Reset password link sent successfully!");
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it("answers 400 for an invalid email", async () => {
        const res = await request(app).post("/api/password/reset-link").send({ email: "not-an-email" });

        expect(res.status).toBe(400);
        expect(res.body.errors[0]).toEqual({ field: "email", message: "Invalid email address" });
    });
});

describe("GET /api/password/reset-password/:userId/:token", () => {
    it("answers 200 'Link is valid!' for a valid link", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");

        const res = await request(app).get(`/api/password/reset-password/${user._id}/${token}`);

        expect(res.status).toBe(200);
        expect(res.body.message).toBe("Link is valid!");
    });

    it("answers 400 'Invalid link!' for a wrong token (the page shows its 'link expired' screen)", async () => {
        const user = await createUser();

        const res = await request(app).get(`/api/password/reset-password/${user._id}/wrong-token`);

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Invalid link!");
    });

    it("answers 404 for a mangled user id", async () => {
        const res = await request(app).get("/api/password/reset-password/not-an-id/abc");

        expect(res.status).toBe(404);
    });
});

describe("POST /api/password/reset-password/:userId/:token", () => {
    it("answers 200 and the user can log in with the new password", async () => {
        const user = await createUser({ email: "mo@example.com" });
        const { token } = await issueToken(user._id, "reset-password");

        const res = await request(app).post(`/api/password/reset-password/${user._id}/${token}`).send({ password: NEW_PASSWORD });

        expect(res.status).toBe(200);
        expect(res.body.message).toBe("Password reset successfully!");
        const loginRes = await request(app).post("/api/auth/login").send({ email: "mo@example.com", password: NEW_PASSWORD });
        expect(loginRes.status).toBe(200);
    });

    it("answers 400 for a weak password and keeps the old one", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");

        const res = await request(app).post(`/api/password/reset-password/${user._id}/${token}`).send({ password: "password" });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Validation failed");
        expect(await bcrypt.compare(TEST_PASSWORD, (await User.findById(user._id))!.password!)).toBe(true);
    });

    it("answers 400 when the link was already used", async () => {
        const user = await createUser();
        const { token } = await issueToken(user._id, "reset-password");
        const url = `/api/password/reset-password/${user._id}/${token}`;
        await request(app).post(url).send({ password: NEW_PASSWORD });

        const res = await request(app).post(url).send({ password: "An0ther-one!" });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Invalid link!");
    });
});
