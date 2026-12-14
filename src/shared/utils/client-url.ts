/**
 * A link into the frontend, for emails and Stripe redirects.
 *
 * CLIENT_DOMAIN may list several origins, comma-separated (CORS allows all of them, see
 * app.ts); links always use the first one, which is the main domain.
 *
 *   clientUrl("/users/42/verify/abc")  →  "https://wasfa.vercel.app/users/42/verify/abc"
 */
export const clientUrl = (path: string) => {
    const origin = (process.env.CLIENT_DOMAIN ?? "").split(",")[0].trim().replace(/\/+$/, "");
    return `${origin}${path}`;
};
