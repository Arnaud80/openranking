"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/challenges", label: "Défis" },
  { href: "/tournaments", label: "Tournois" },
  { href: "/clubs", label: "Clubs" },
  { href: "/aide", label: "Aide" },
];

export function HeaderNav({ className }: { className: string }) {
  const pathname = usePathname();

  return (
    <nav className={className}>
      {items.map((item) => {
        const active = pathname.startsWith(item.href);
        return (
          <Link key={item.href} href={item.href} className={active ? "active" : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
