import Link from "next/link";

const COLUMNS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Shop",
    links: [
      { href: "/collections", label: "Collections" },
      { href: "/men", label: "Men" },
      { href: "/women", label: "Women" },
      { href: "/new-arrivals", label: "New arrivals" },
      { href: "/accessories", label: "Accessories" },
      { href: "/footwear", label: "Footwear" },
      { href: "/trending", label: "Trending" },
    ],
  },
  {
    title: "Atelier",
    links: [
      { href: "/atelier", label: "AI Atelier" },
      { href: "/stylist", label: "AI stylist" },
      { href: "/saved-looks", label: "Saved looks" },
      { href: "/search", label: "AI search" },
      { href: "/for-you", label: "For you" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/account", label: "Your account" },
      { href: "/admin", label: "Admin (demo)" },
      { href: "/wishlist", label: "Wishlist" },
      { href: "/cart", label: "Your bag" },
      { href: "/#newsletter", label: "Newsletter" },
      { href: "/#shop-look", label: "Shop the look" },
    ],
  },
];

export default function SiteFooter() {
  return (
    <footer className="border-t border-[#ded8d5] bg-ivory">
      <div className="mx-auto w-full max-w-[1600px] px-4 py-14 sm:px-6 lg:px-10">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div>
            <p className="font-display text-[34px] tracking-[0.08em]">VÉLUNE</p>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-ink-soft">
              Luxury tailoring with an AI styling atelier —{" "}
              <span className="display-italic">virtual fitting</span>, personal
              styling and runway looks, composed for you.
            </p>
          </div>
          {COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <p className="eyebrow text-ink-muted">{column.title}</p>
              <ul className="mt-4 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.href + link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-ink-soft transition hover:text-crimson"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-12 flex flex-col gap-2 border-t hairline pt-6 text-[12px] tracking-wide text-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 VÉLUNE — a ZENVAYR concept storefront.</p>
          <p>Concept storefront — payments and shipping are simulated.</p>
        </div>
      </div>
    </footer>
  );
}
