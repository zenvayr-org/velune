"""Explicit admin promotion CLI (Phase 4).

Usage (from backend/, with DATABASE_URL configured):
    python -m app.promote_admin customer@example.com
    python -m app.promote_admin customer@example.com --revoke

Promotes an EXISTING, email-verified user to admin. Never run
automatically, never creates a user, never sets a password. There is no
public role-assignment endpoint.
"""
import argparse
import asyncio
import sys

from sqlalchemy import select

from app import auth as a
from app import models as m
from app.config import get_settings
from app.db import make_engine, make_session_factory


async def main() -> int:
    parser = argparse.ArgumentParser(description="Promote a verified VÉLUNE user to admin.")
    parser.add_argument("email", help="Existing verified user's email")
    parser.add_argument("--revoke", action="store_true",
                        help="Remove the admin role instead of granting it")
    args = parser.parse_args()
    email = a.normalize_email(args.email)
    settings = get_settings()
    engine = make_engine(settings.require("database_url"))
    try:
        async with make_session_factory(engine)() as session:
            user = (await session.execute(
                select(m.User).where(m.User.email == email))).scalar_one_or_none()
            if user is None:
                print(f"No user with email {email}. Register + verify first.")
                return 1
            if user.email_verified_at is None or user.status != "active":
                print(f"User {email} is not verified/active (status={user.status}).")
                return 1
            if args.revoke:
                role = (await session.execute(
                    select(m.Role).where(m.Role.name == "admin"))).scalar_one_or_none()
                if role is not None:
                    link = await session.get(m.UserRole, (user.id, role.id))
                    if link is not None:
                        await session.delete(link)
                await a.revoke_sessions(session, user.id, "admin_revoked")
                print(f"Admin role revoked for {email}; sessions revoked.")
            else:
                await a.ensure_role(session, user, "admin")
                print(f"{email} is now an admin. Sign in again to use /admin.")
            await session.commit()
            return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
