import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      roles: string[];
      provider: string;
    } & DefaultSession["user"];
  }
  interface User {
    sessionId?: string;
    roles?: string[];
    provider?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    sessionId?: string;
    roles?: string[];
    provider?: string;
  }
}
