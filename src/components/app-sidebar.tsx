"use client";

import { Activity, Archive, Bell, Briefcase, Building2, Gauge, Inbox, ListChecks, Lock, Rocket, SlidersHorizontal, SquarePlus, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { ListLink } from "@/components/list-memory";
import { Logo } from "@/components/logo";
import { useTourPage } from "@/components/tour/tour-page";
import { usd } from "@/lib/format";
import { cn } from "@/lib/utils";

/** What the menu shows beside its items, read by the layout. Null while it loads. */
export interface MenuData {
  /** Jobs at or above the draft score, waiting in the Inbox. */
  best: number;
  /** Drafts waiting in Review. */
  drafted: number;
  /** Applications you sent that are still going (not rejected). */
  applications: number;
  /** Companies waiting at "found", for you to look at. */
  companies: number;
  /** Notifications you haven't read. */
  unread: number;
  /** Features closed because some setup is missing, as the finish step names them. */
  closed: string[];
  usedUsd: number;
  capUsd: number;
}

const ITEMS = [
  { href: "/", label: "Inbox", icon: Inbox, count: (d: MenuData) => d.best },
  { href: "/add", label: "Add a job", icon: SquarePlus },
  { href: "/review", label: "Review", icon: ListChecks, count: (d: MenuData) => d.drafted },
  { href: "/applications", label: "Applications", icon: Briefcase, count: (d: MenuData) => d.applications },
  { href: "/companies", label: "Companies", icon: Building2, count: (d: MenuData) => d.companies },
  { href: "/dropped", label: "Dropped", icon: Archive },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/settings", label: "Settings", icon: SlidersHorizontal },
  { href: "/setup", label: "Setup", icon: Rocket },
  { href: "/notifications", label: "Notifications", icon: Bell, count: (d: MenuData) => d.unread },
];

/** Each item's name for the guided tour, which lights some of them up. */
const spotOf = (href: string) => `nav-${href.slice(1) || "inbox"}`;
export const MENU_SPOTS = ITEMS.map((item) => spotOf(item.href));

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/" || pathname.startsWith("/jobs");
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavMenu({ pathname, data }: { pathname: string | null; data: MenuData | null }) {
  return (
    <SidebarMenu className="gap-1">
      {ITEMS.map(({ href, label, icon: Icon, count }) => {
        const active = pathname !== null && isActive(pathname, href);
        const n = data && count ? count(data) : 0;
        return (
          <SidebarMenuItem key={href} data-tour={spotOf(href)}>
            <SidebarMenuButton
              render={<ListLink href={href} />}
              isActive={active}
              tooltip={label}
              size="lg"
              className="relative h-10 before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand before:opacity-0 before:transition-opacity data-active:before:opacity-100 group-data-[collapsible=icon]:p-2! group-data-[collapsible=icon]:before:hidden"
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </SidebarMenuButton>
            {href === "/setup" && !!data?.closed.length && (
              <SidebarMenuBadge className="top-2.5! right-2 gap-1 rounded-full bg-(--tone-orange-bg) px-1.5 text-(--tone-orange-fg)" title={`Closed until set up: ${data.closed.join(", ")}`}>
                <Lock className="size-3" aria-hidden="true" />
                {data.closed.length}
                <span className="sr-only"> closed: {data.closed.join(", ")}</span>
              </SidebarMenuBadge>
            )}
            {n > 0 && <SidebarMenuBadge className="top-2.5! right-2 rounded-full bg-(--tone-blue-bg) px-1.5 text-(--tone-blue-fg)">{n}</SidebarMenuBadge>}
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

function ActiveNavMenu({ data }: { data: MenuData | null }) {
  // During the guided tour, the page its stop is on.
  const tourPage = useTourPage();
  const pathname = usePathname();
  return <NavMenu pathname={tourPage ?? pathname} data={data} />;
}

/** GitHub's own mark: the icon set has no brand logos. */
function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

/** Where the app comes from, and who made it. They open in your everyday browser. */
function AboutLinks() {
  const links = [
    { href: "https://github.com/AbdenourWN/job-hunt-app", label: "Job Hunt on GitHub", icon: <GitHubMark /> },
    { href: "https://github.com/AbdenourWN", label: "Made by AbdenourWN", icon: <UserRound aria-hidden="true" /> },
  ];
  return (
    <SidebarMenu className="gap-0.5">
      {links.map(({ href, label, icon }) => (
        <SidebarMenuItem key={href}>
          <SidebarMenuButton render={<a href={href} target="_blank" rel="noopener noreferrer" />} tooltip={label} className="text-xs text-sidebar-foreground/70">
            {icon}
            <span>{label}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

/** Today's AI usage against the daily cap. */
function Usage({ data }: { data: MenuData | null }) {
  const share = data && data.capUsd > 0 ? Math.min(100, (data.usedUsd / data.capUsd) * 100) : 0;
  const bar = share >= 90 ? "bg-(--tone-red-fg)" : share >= 70 ? "bg-(--tone-orange-fg)" : "bg-brand";
  return (
    <ListLink
      href="/activity"
      className="block rounded-lg p-2 text-xs outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:hidden"
    >
      <span className="flex items-center justify-between gap-2 text-sidebar-foreground/80">
        <span className="flex items-center gap-1.5 font-medium">
          <Gauge className="size-3.5" aria-hidden="true" />
          AI today
        </span>
        <span className="tabular-nums">{data ? (data.capUsd > 0 ? `${usd(data.usedUsd)} of ${usd(data.capUsd)}` : usd(data.usedUsd)) : "…"}</span>
      </span>
      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-sidebar-accent" aria-hidden="true">
        <span
          className={cn("block h-full rounded-full transition-[width] duration-700", bar)}
          style={{ width: `${share}%` }}
        />
      </span>
    </ListLink>
  );
}

export function AppSidebar({ data }: { data: MenuData | null }) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<ListLink href="/" />} size="lg">
              <Logo className="size-8" />
              <span className="font-heading text-base font-bold">Job Hunt</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            {/* The address is only known per request; the plain menu stands in until it is. */}
            <Suspense fallback={<NavMenu pathname={null} data={data} />}>
              <ActiveNavMenu data={data} />
            </Suspense>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <AboutLinks />
        <Usage data={data} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
