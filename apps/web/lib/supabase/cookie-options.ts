/**
 * Session cookies must travel inside the Telegram Web mini-app iframe, which is a
 * third-party context for seller.puseta.website. Default SameSite=Lax cookies are
 * never sent there, so the middleware kept redirecting the mini-app to /login.
 * SameSite=None requires Secure, which is fine because production is HTTPS.
 */
export const authCookieOptions = {
  path: "/",
  sameSite: "none" as const,
  secure: process.env.NODE_ENV === "production",
};
