import { handlers } from "@/auth";

// /api/auth/* is reserved for Auth.js (sign-in, callback, session, CSRF).
export const { GET, POST } = handlers;
