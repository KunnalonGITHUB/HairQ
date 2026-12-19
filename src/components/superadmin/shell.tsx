"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { IconCalendar, IconGrid, IconLogout, IconMenu, IconScissors, IconSettings, IconUsers, IconX } from "@/components/icons";
import { cx, Toaster, toast } from "@/components/ui";
import { authRequestHeaders } from "@/lib/auth-client";

const NAV = [
  { href: "/superadmin", label: "Dashboard", icon: IconGrid },
  { href: "/superadmin/salons", label: "Salon directory", icon: IconUsers },
  { href: "/superadmin/subscriptions", label: "Subscriptions", icon: IconCalendar },
  { href: "/superadmin/features", label: "Feature access", icon: IconSettings },
];

export function SuperadminShell({ admin, children }: { admin: { name: string; email: string }; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  // The mobile menu closes itself on navigation.
  const open = openedAt === pathname;
  const setOpen = (value: boolean) => setOpenedAt(value ? pathname : null);

  const logout = async () => {
    try {
      await fetch("/api/superadmin/auth", {
        method: "POST",
        credentials: "same-origin",
        headers: await authRequestHeaders(),
        body: JSON.stringify({ action: "logout" }),
      });
    } catch {
      toast("Could not sign out. Please try again.", "err");
      return;
    }
    router.push("/superadmin/login");
    router.refresh();
  };

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-5 pb-5 pt-5">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-clay text-white">
          <IconScissors width={16} height={16} />
        </span>
        <span>
          <span className="block text-[15px] font-semibold leading-none tracking-[-0.02em]">HairQ</span>
          <span className="block text-[10.5px] uppercase tracking-[0.12em] text-faint">Superadmin</span>
        </span>
        <button className="ml-auto p-1 text-muted lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
          <IconX width={18} height={18} />
        </button>
      </div>
      <div className="flex-1 space-y-0.5 px-3">
        {NAV.map((item) => {
          const active = item.href === "/superadmin" ? pathname === item.href : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cx(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors",
                active ? "bg-ink text-white" : "text-ink-2 hover:bg-black/[0.04]",
              )}
            >
              <Icon width={16} height={16} className={active ? "opacity-90" : "opacity-60"} />
              {item.label}
            </Link>
          );
        })}
      </div>
      <div className="border-t border-line px-4 py-3">
        <p className="truncate text-[13px] font-medium">{admin.name}</p>
        <p className="truncate text-[11.5px] text-muted">{admin.email}</p>
        <button className="btn btn-ghost btn-sm mt-2 w-full justify-start" onClick={logout}>
          <IconLogout width={15} height={15} />
          Sign out
        </button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="hidden border-r border-line bg-paper-2 lg:sticky lg:top-0 lg:block lg:h-dvh">{nav}</aside>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} aria-label="Close menu" />
          <aside className="absolute inset-y-0 left-0 w-[260px] bg-paper-2 shadow-xl">{nav}</aside>
        </div>
      ) : null}
      <div className="min-w-0">
        <header className="flex items-center gap-3 border-b border-line px-4 py-3 lg:hidden">
          <button className="p-1" onClick={() => setOpen(true)} aria-label="Open menu">
            <IconMenu width={20} height={20} />
          </button>
          <span className="text-[14px] font-semibold">HairQ Superadmin</span>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}
