"""Phase 5.4 colour CLI: sync approved swatches, optionally extract.

  python -m app.ai.extract_colors              # swatches for all products
  python -m app.ai.extract_colors --extract    # + K-Means from first photo
                                               #   where no swatch exists
Image fetch reuses the 5.2 trusted-host/size/time bounds. Admin overrides
are never touched. Idempotent.
"""
import argparse
import asyncio

from sqlalchemy import select

from app import models as m
from app.ai import recommend
from app.ai.colors import extract_colors
from app.ai.indexing import fetch_image
from app.config import get_settings
from app.db import make_engine, make_session_factory


async def run(extract: bool) -> None:
    settings = get_settings()
    engine = make_engine(settings.require("database_url"))
    factory = make_session_factory(engine)
    swatched = extracted = failed = 0
    async with factory() as session:
        products = (await session.execute(select(m.Product).where(
            m.Product.status == "published"))).scalars().all()
        for product in products:
            palette = await recommend.sync_swatches(session, product.id)
            if palette:
                swatched += 1
                continue
            if not extract:
                continue
            image = (await session.execute(select(m.ProductImage).where(
                m.ProductImage.product_id == product.id)
                .order_by(m.ProductImage.position))).scalars().first()
            if image is None:
                continue
            try:
                data = await fetch_image(image.src)
                colors = extract_colors(data)
            except Exception as exc:  # reported, never fabricated
                failed += 1
                print(f"extract failed {product.slug}: {exc}")
                continue
            if colors:
                await recommend.store_extracted(
                    session, product.id, colors, image.id)
                extracted += 1
        await session.commit()
    await engine.dispose()
    print(f"products={len(products)} swatch_synced={swatched} "
          f"extracted={extracted} failed={failed}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--extract", action="store_true")
    asyncio.run(run(parser.parse_args().extract))


if __name__ == "__main__":
    main()
