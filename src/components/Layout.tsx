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

      <header className="sticky top-0 z-40 border-b border-[var(--border-warm)] bg-[var(--surface-canvas)]/90 backdrop-blur-md transition-colors duration-300">
        <div className="bg-[var(--brand-green-900)] px-4 py-2 text-center text-[11px] font-medium tracking-[0.16em] uppercase text-[#FBF6EE] sm:text-xs">
          <span>The Fruit Cup</span>
          <span className="mx-2 text-[var(--gold-400)]">&bull;</span>
          <span>Fresh Fruit Cups, Dry Fruits, Parfaits &amp; Drinks</span>
          <span className="hidden sm:inline">
            <span className="mx-2 text-[var(--gold-400)]">&bull;</span>
            Pickup &amp; Local Delivery
          </span>
        </div>

        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <Link to="/" className="group flex min-h-11 items-center gap-3 rounded-xl pr-2">
            <img
              src="/images/fruit-cup-logo.png"
              alt="The Fruit Cup badge"
              width={46}
              height={46}
              className="h-11 w-11 shrink-0 rounded-full border border-[var(--gold-400)]/60 bg-white object-contain shadow-xs transition-transform duration-500 group-hover:scale-105"
            />
            <div>
              <span className="block font-serif text-xl font-semibold tracking-tight text-[var(--brand-green-900)] sm:text-2xl">
                The Fruit Cup
              </span>
              <span className="block text-[11px] uppercase tracking-[0.14em] text-[var(--ink-secondary)]">
                Botanical Kitchen &amp; Pantry
              </span>
            </div>
          </Link>

          <nav aria-label="Primary workspaces" className="hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map((item) => {
              const Icon = item.icon;
              const isActive = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.08em] transition-all duration-300 ${
                    isActive
                      ? "bg-[var(--brand-green-700)] text-[#FBF6EE] shadow-xs"
                      : "text-[var(--ink-primary)] hover:bg-[var(--surface-champagne)]/60 hover:text-[var(--brand-green-900)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              to="/cart"
              aria-label={`Shopping bag with ${itemCount} items`}
              className="group inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--gold-500)]/50 bg-[var(--surface-card)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--brand-green-900)] shadow-xs transition-all duration-300 hover:-translate-y-0.5 hover:border-[var(--gold-700)] hover:bg-[var(--surface-champagne)]/40"
            >
              <ShoppingBag
                className="h-4 w-4 text-[var(--gold-700)] transition-transform duration-300 group-hover:scale-110"
                aria-hidden="true"
              />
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

      <main key={pathname} id="main-content" className="page-enter flex-1">
        {children}
      </main>

      <footer className="mt-20 border-t border-[var(--gold-500)]/30 bg-[var(--brand-green-900)] text-[#FBF6EE]">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-3 lg:px-8">
          <div>
            <p className="font-script text-2xl text-[var(--gold-400)]">Handcrafted Daily</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold tracking-tight text-[#FBF6EE]">
              The Fruit Cup
            </h2>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#DCCCB2]">
              Single-brand online storefront and physical-shop ordering for dry fruits, fresh fruit
              cups, parfaits, and cold-pressed drinks.
            </p>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--gold-400)]">
              Workspaces
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#EBDFCC]">
              <li>
                <Link to="/" className="transition-colors hover:text-[var(--gold-400)]">
                  Customer Storefront
                </Link>
              </li>
              <li>
                <Link to="/account" className="transition-colors hover:text-[var(--gold-400)]">
                  Customer Account
                </Link>
              </li>
              <li>
                <Link to="/admin" className="transition-colors hover:text-[var(--gold-400)]">
                  Admin Login &amp; Dashboard
                </Link>
              </li>
              <li>
                <Link to="/staff" className="transition-colors hover:text-[var(--gold-400)]">
                  Staff Portal
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--gold-400)]">
              Business &amp; Tax Status
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[#DCCCB2]">
              City, shop addresses, delivery fees, and GST invoice details remain configurable in
              Admin Settings until confirmed by the owner.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
