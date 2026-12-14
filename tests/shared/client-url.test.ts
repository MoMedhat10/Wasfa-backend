import { describe, it, expect, afterEach, vi } from "vitest";
import { clientUrl } from "@shared/utils/client-url";

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("clientUrl", () => {
    it("joins CLIENT_DOMAIN and the path", () => {
        vi.stubEnv("CLIENT_DOMAIN", "https://wasfa.vercel.app");

        expect(clientUrl("/plans")).toBe("https://wasfa.vercel.app/plans");
    });

    it("uses only the first origin when several are listed", () => {
        vi.stubEnv("CLIENT_DOMAIN", "https://wasfa.vercel.app,https://www.wasfa.app");

        expect(clientUrl("/plans")).toBe("https://wasfa.vercel.app/plans");
    });

    it("ignores spaces around the origins", () => {
        vi.stubEnv("CLIENT_DOMAIN", "  https://wasfa.vercel.app , https://www.wasfa.app");

        expect(clientUrl("/plans")).toBe("https://wasfa.vercel.app/plans");
    });

    it("doesn't double the slash when CLIENT_DOMAIN ends with one", () => {
        vi.stubEnv("CLIENT_DOMAIN", "https://wasfa.vercel.app/");

        expect(clientUrl("/plans")).toBe("https://wasfa.vercel.app/plans");
    });
});
