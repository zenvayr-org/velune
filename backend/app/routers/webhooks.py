"""Provider webhooks (Phase 6.3).

Resend delivery events arrive directly at FastAPI (never through the
Next.js /api/store allowlist). The raw body is verified with the Svix
signing scheme before any parsing is trusted; event ids are
deduplicated; the provider message id must match an outbox row we sent.
Delivery status is recorded separately from payment/shipment status.
Disabled (503) until RESEND_WEBHOOK_SECRET is configured.
"""
from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app import mailer
from app.deps import get_session, settings_for
from app.errors import ApiError

router = APIRouter(tags=["webhooks"])


@router.post("/webhooks/resend")
async def resend_webhook(request: Request,
                         session: AsyncSession = Depends(get_session)):
    settings = settings_for(request)
    if not settings.resend_webhook_secret:
        raise ApiError(503, "webhook_not_configured",
                       "Email webhooks are not configured.")
    raw = await request.body()
    try:
        event = mailer.verify_resend_webhook(
            settings.resend_webhook_secret,
            svix_id=request.headers.get("svix-id", ""),
            svix_timestamp=request.headers.get("svix-timestamp", ""),
            svix_signature=request.headers.get("svix-signature", ""),
            raw_body=raw)
    except mailer.WebhookError:
        raise ApiError(401, "webhook_signature_invalid",
                       "Webhook signature verification failed.")
    outcome = await mailer.record_webhook(
        session, provider_event_id=request.headers["svix-id"], event=event)
    return {"status": outcome}
