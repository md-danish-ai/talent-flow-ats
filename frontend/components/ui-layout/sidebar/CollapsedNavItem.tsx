"use client";

import React from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { NavSection } from "@lib/routes/types";
import { NAV_ACTIVE, NAV_IDLE } from "./styles";

interface CollapsedNavItemProps {
  section: NavSection;
  pathname: string;
  onExpand: () => void;
}

/**
 * Icon-only sidebar item rendered when the desktop sidebar is collapsed.
 * Shows a hover flyout tooltip/menu with section title and sub-links.
 */
export const CollapsedNavItem: React.FC<CollapsedNavItemProps> = ({
  section,
  pathname,
  onExpand,
}) => {
  const isItem = section.type === "item";
  const isSectionActive = isItem
    ? pathname === section.href
    : section.items.some((item) => pathname === item.href);

  const iconCls = section.disabled
    ? "w-12 h-12 flex items-center justify-center rounded-lg border border-dashed border-amber-400/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/20 text-amber-600/80 dark:text-amber-400/80 cursor-not-allowed"
    : `w-12 h-12 flex items-center justify-center rounded-lg transition-all duration-300 ${
        isSectionActive
          ? "bg-brand-primary/10 dark:bg-brand-primary/20 text-brand-primary shadow-md shadow-brand-primary/10 border-2 border-brand-primary/60 dark:border-brand-primary/50"
          : "text-slate-500 dark:text-slate-400 border-2 border-transparent hover:border-brand-primary/40 dark:hover:border-brand-primary/30 hover:bg-brand-primary/[0.06] dark:hover:bg-brand-primary/[0.12] hover:text-brand-primary hover:shadow-md hover:shadow-brand-primary/15 dark:hover:shadow-brand-primary/25 hover:-translate-y-0.5"
      }`;

  return (
    <div className="relative group flex flex-col items-center">
      {section.disabled ? (
        <div aria-disabled="true" className={iconCls}>
          {section.icon}
        </div>
      ) : isItem ? (
        <Link href={section.href!} className={iconCls}>
          {section.icon}
        </Link>
      ) : (
        <button onClick={onExpand} className={iconCls}>
          {section.icon}
        </button>
      )}

      <div className="absolute left-full ml-2 w-48 bg-card border border-border rounded-md shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 overflow-hidden">
        <div className="p-3 border-b border-border bg-muted/20 flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-foreground uppercase tracking-wider">
            {section.title}
          </span>
          {section.disabled && (
            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 shrink-0">
              <Lock className="w-3 h-3" />
            </span>
          )}
        </div>
        {!isItem && (
          <div className="p-1">
            {section.items.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className={`block px-3 py-2 rounded-md text-sm transition-colors ${
                  pathname === item.href ? NAV_ACTIVE : NAV_IDLE
                }`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
