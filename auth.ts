/**
 * Auth.js (NextAuth v5) — Phase 4.
 *
 * Browser sign-in only: encrypted HttpOnly cookie sessions (Secure in
 * production, SameSite=Lax, Auth.js CSRF protection). FastAPI remains the
 * only service that accesses Neon and owns password verification, the
 * canonical user, roles and session revocation — there is NO Auth.js
 * database adapter and no second users table.
 *
 * Credentials authorize() and the Google signIn callback exchange with
 * FastAPI over scoped service authentication; the returned canonical user
 * id + revocable server session id live in the encrypted JWT (never in
 * localStorage, never exposed in the session response). Protected API
 * calls mint a fresh 60s EdDSA assertion server-side (lib/server/fastapi).
 *
 * Google is registered only when AUTH_GOOGLE_ID/SECRET are configured;
 * without them the UI shows Google as pending (live check not claimed).
 * Callback URLs: dev  http://localhost:3000/api/auth/callback/google
 *                prod https://<domain>/api/auth/callback/google
 */
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { safeCallbackUrl } from "@/lib/auth-redirect";
import {
  FastApiError,
  clientIpFrom,
  serviceCall,
  type SessionExchange,
} from "@/lib/server/fastapi";

export const GOOGLE_ENABLED = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

// Short-lived handoff from the Google signIn callback (which performs the
// FastAPI exchange) to the jwt callback in the same request flow.
const googleHandoff = new Map<string, { exchange: SessionExchange; exp: number }>();

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: {
    strategy: "jwt",
    // Absolute cap mirrors the backend server-session lifetime (7 days);
    // idle expiry + revocation are enforced by FastAPI per request.
    maxAge: 7 * 24 * 60 * 60,
    updateAge: 60 * 60,
  },
  pages: { signIn: "/account", error: "/account" },
  providers: [
    Credentials({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const email = String(credentials?.email ?? "");
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;
        try {
          const exchange = await serviceCall<SessionExchange>(
            "verify-credentials", "verify-credentials",
            { email, password }, clientIpFrom(request.headers));
          return {
            id: exchange.user.id,
            name: exchange.user.display_name,
            email: exchange.user.email,
            sessionId: exchange.session_id,
            roles: exchange.user.roles,
            provider: "credentials",
          };
        } catch (err) {
          if (err instanceof FastApiError
              && err.code === "email_not_verified") {
            throw new Error("email_not_verified");
          }
          if (err instanceof FastApiError
              && err.code === "account_disabled") {
            throw new Error("account_disabled");
          }
          return null; // generic invalid-credentials handling by Auth.js
        }
      },
    }),
    ...(GOOGLE_ENABLED
      ? [Google({
          clientId: process.env.AUTH_GOOGLE_ID,
          clientSecret: process.env.AUTH_GOOGLE_SECRET,
          authorization: { params: { scope: "openid email profile" } },
        })]
      : []),
  ],
  callbacks: {
    async signIn({ account, profile, user }) {
      if (account?.provider !== "google") return true;
      // Provider-validated claims only (Auth.js verified the Google ID
      // token / userinfo). Client-posted profile JSON is never trusted.
      const subject = String(profile?.sub ?? account.providerAccountId ?? "");
      const email = String(profile?.email ?? user?.email ?? "");
      const emailVerified = Boolean(
        (profile as { email_verified?: boolean } | undefined)?.email_verified);
      if (!subject || !email) return "/account?error=google_failed";
      try {
        const exchange = await serviceCall<SessionExchange>(
          "google", "google",
          { subject, email, email_verified: emailVerified,
            display_name: String(profile?.name ?? user?.name ?? "") },
          "oauth-callback");
        googleHandoff.set(subject, { exchange, exp: Date.now() + 120_000 });
        return true;
      } catch (err) {
        if (err instanceof FastApiError
            && err.code === "google_link_required") {
          // Safe conflict flow: never auto-link on email match.
          return "/account?error=google_link_required";
        }
        if (err instanceof FastApiError
            && err.code === "google_email_unverified") {
          return "/account?error=google_email_unverified";
        }
        return "/account?error=google_failed";
      }
    },
    async jwt({ token, user, account, profile }) {
      if (user) {
        const u = user as typeof user & {
          sessionId?: string; roles?: string[]; provider?: string;
        };
        if (account?.provider === "google") {
          const subject = String(profile?.sub ?? account.providerAccountId ?? "");
          const handoff = googleHandoff.get(subject);
          googleHandoff.delete(subject);
          if (!handoff || handoff.exp < Date.now()) return null;
          token.sub = handoff.exchange.user.id;
          token.name = handoff.exchange.user.display_name;
          token.email = handoff.exchange.user.email;
          token.sessionId = handoff.exchange.session_id;
          token.roles = handoff.exchange.user.roles;
          token.provider = "google";
        } else {
          token.sub = u.id;
          token.sessionId = u.sessionId;
          token.roles = u.roles ?? ["customer"];
          token.provider = u.provider ?? "credentials";
        }
      }
      return token;
    },
    async session({ session, token }) {
      // Expose identity + roles for UI gating only. The backend session id
      // and any token material stay server-side; FastAPI re-checks roles
      // and revocation from the database on every protected request.
      session.user.id = String(token.sub ?? "");
      session.user.roles = (token.roles as string[] | undefined) ?? ["customer"];
      session.user.provider = String(token.provider ?? "credentials");
      return session;
    },
    async redirect({ url, baseUrl }) {
      if (url.startsWith(baseUrl)) {
        return `${baseUrl}${safeCallbackUrl(url.slice(baseUrl.length))}`;
      }
      return `${baseUrl}${safeCallbackUrl(url)}`;
    },
  },
  events: {
    async signOut(message) {
      // Revoke the server-side session so the cookie alone is worthless.
      const sessionId = "token" in message
        ? (message.token as { sessionId?: string } | null)?.sessionId
        : undefined;
      if (sessionId) {
        try {
          await serviceCall("logout", "logout",
            { session_id: sessionId }, "sign-out");
        } catch {
          // Best effort: FastAPI also enforces idle/absolute expiry.
        }
      }
    },
  },
});
