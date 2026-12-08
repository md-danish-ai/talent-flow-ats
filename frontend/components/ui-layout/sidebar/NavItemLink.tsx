"use client";

import React from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { NavSection } from "@lib/routes/types";
import { NAV_ACTIVE, NAV_IDLE, ICON_ACTIVE, ICON_IDLE } from "./styles";
import { Typography } from "@components/ui-elements/Typography";
import { Tooltip } from "@components/ui-elements/Tooltip";
import { useRipple, RippleContainer } from "@components/ui-elements/Ripple";

interface NavItemLinkProps {
  section: NavSection;
  pathname: string;
  onClick?: () => void;
}

/** Single flat nav link — used when section.type === "item" */
export const NavItemLink: React.FC<NavItemLinkProps> = ({
  section,
  pathname,
  onClick,
}) => {
  const isActive =
    pathname === section.href ||
    (section.href !== "/" && pathname.startsWith(section.href + "/"));
  const { ripples, createRipple, removeRipple } = useRipple();

  const handleLinkClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    createRipple(event);
    if (onClick) onClick();
  };

  if (section.disabled) {
    return (
      <div
        aria-disabled="true"
        title="Locked - ArcCRM Sync is currently disabled"
        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium border border-dashed border-amber-400/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/20 text-slate-600 dark:text-slate-300 cursor-not-allowed select-none"
      >
        <Typography
          variant="span"
          className="text-amber-600/80 dark:text-amber-400/80"
        >
          {section.icon}
        </Typography>
        <Typography variant="body4" weight="semibold" as="span" color="inherit">
          {section.title}
        </Typography>
        <div className="ml-auto shrink-0 flex items-center">
          <Tooltip content="Locked - Currently disabled" side="right">
            <span className="inline-flex items-center justify-center px-1.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400">
              <Lock className="w-3.5 h-3.5" />
            </span>
          </Tooltip>
        </div>
      </div>
    );
  }

  return (
    <Link
      href={section.href!}
      onClick={handleLinkClick}
      className={`relative overflow-hidden w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 group ${
        isActive ? NAV_ACTIVE : NAV_IDLE
      }`}
    >
      <Typography variant="span" className={isActive ? ICON_ACTIVE : ICON_IDLE}>
        {section.icon}
      </Typography>
      <Typography variant="body4" weight="semibold" as="span" color="inherit">
        {section.title}
      </Typography>

      <RippleContainer
        ripples={ripples}
        onRemove={removeRipple}
        color="bg-brand-primary/20"
      />
    </Link>
  );
};
