import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, ShoppingBag, ShieldCheck, Store, Truck, User, X } from "lucide-react";
import { useCart } from "@/context/CartContext";

const NAV_LINKS = [
  { to: "/", label: "Storefront", icon: Store },
  { to: "/account", label: "Account", icon: User },
  { to: "/admin", label: "Admin Login", icon: ShieldCheck },
  { to: "/staff", label: "Staff Portal", icon: Truck },
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { itemCount } = useCart();
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-[var(--border-warm)] bg-[var(--surface-card)]/95 backdrop-blur-xs">
        <div className="bg-[var(--brand-green-900)] px-4 py-2 text-center text-xs font-medium text-white sm:text-sm">
          The Fruit Cup &bull; Fresh Fruit Cups, Dry Fruits, Parfaits &amp; Drinks (Pickup &amp; Local Delivery)
        </div>

        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <Link to="/" className="flex min-h-11 items-center gap-3 rounded-xl pr-2">
            <img
              src="/images/fruit-cup-logo.png"
              alt="The Fruit Cup badge"
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-full border border-[var(--brand-green-200)] bg-white object-contain"
            />
            <div>
              <span className="block font-serif text-lg font-bold leading-tight text-[var(--brand-green-900)] sm:text-xl">
                The Fruit Cup
              </span>
              <span className="block text-xs text-[var(--ink-secondary)]">
                Dry Fruits, Fruit Cups, Parfaits &amp; Drinks
              </span>
            </div>
          </Link>

          <nav aria-label="Primary workspaces" className="hidden items-center gap-1.5 lg:flex">
            {NAV_LINKS.map((item) => {
              const Icon = item.icon;
              const isActive = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${
                    isActive
                      ? "bg-[var(--surface-tint-green)] text-[var(--brand-green-900)] ring-1 ring-[var(--brand-green-200)]"
                      : "text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              to="/cart"
              aria-label={`Shopping bag with ${itemCount} items`}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--brand-green-200)] bg-[var(--surface-canvas)] px-4 py-2 text-sm font-semibold text-[var(--brand-green-900)] hover:bg-[var(--surface-tint-green)]"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>Bag ({itemCount})</span>
            </Link>

            <button
              ref={menuButtonRef}
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-warm)] bg-[var(--surface-canvas)] lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="fixed inset-0 z-50 flex justify-end bg-black/40 lg:hidden"
          >
            <div className="flex h-full w-72 max-w-full flex-col gap-4 border-l border-[var(--border-warm)] bg-[var(--surface-card)] p-5 shadow-xl">
              <div className="flex items-center justify-between border-b border-[var(--border-warm)] pb-3">
                <span className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
                  Navigation
                </span>
                <button
                  ref={closeButtonRef}
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => {
                    setMobileOpen(false);
                    menuButtonRef.current?.focus();
                  }}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-warm)]"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <nav aria-label="Mobile links" className="flex flex-col gap-2">
                {NAV_LINKS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileOpen(false)}
                      className="flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold hover:bg-[var(--surface-subtle)]"
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>
        )}
      </header>

      <main id="main-content" className="flex-1">
        {children}
      </main>

      <footer className="mt-16 border-t border-[var(--border-warm)] bg-[var(--surface-subtle)]">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-3 lg:px-8">
          <div>
            <h2 className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
              The Fruit Cup
            </h2>
            <p className="mt-2 max-w-sm text-sm text-[var(--ink-secondary)]">
              Single-brand online storefront and physical-shop ordering for dry fruits, fresh fruit
              cups, parfaits, and drinks.
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--brand-green-900)]">
              Workspaces
            </h2>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link to="/" className="hover:underline">
                  Customer Storefront
                </Link>
              </li>
              <li>
                <Link to="/account" className="hover:underline">
                  Customer Account
                </Link>
              </li>
              <li>
                <Link to="/admin" className="hover:underline">
                  Admin Login &amp; Dashboard
                </Link>
              </li>
              <li>
                <Link to="/staff" className="hover:underline">
                  Staff Portal
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--brand-green-900)]">
              Business &amp; Tax Status
            </h2>
            <p className="mt-3 text-sm text-[var(--ink-secondary)]">
              City, shop addresses, delivery fees, and GST invoice details remain configurable in
              Admin Settings until confirmed by the owner.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
