import { Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { ListLink } from "@/components/list-memory";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type Tone = "green" | "blue" | "violet" | "orange" | "gray" | "red";

// The tints are --tone-* tokens in globals.css, so light and dark each have their own pair.
export const TONES: Record<Tone, string> = {
  green: "bg-(--tone-green-bg) text-(--tone-green-fg)",
  blue: "bg-(--tone-blue-bg) text-(--tone-blue-fg)",
  violet: "bg-(--tone-violet-bg) text-(--tone-violet-fg)",
  orange: "bg-(--tone-orange-bg) text-(--tone-orange-fg)",
  gray: "bg-(--tone-gray-bg) text-(--tone-gray-fg)",
  red: "bg-(--tone-red-bg) text-(--tone-red-fg)",
};

/** A fit score's colour: 80 and up green, the draft score's range blue, middling orange, low red. */
export const scoreTone = (score: number): Tone => (score >= 80 ? "green" : score >= 70 ? "blue" : score >= 50 ? "orange" : "red");

/** Staggers a list's rise-in: each item a little after the one before, the 12th and later together. */
export const stagger = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 12) * 35}ms` });

export function ToneBadge({ tone = "gray", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <Badge title={title} className={cn("h-6 rounded-md px-2 font-medium", TONES[tone], className)}>
      {children}
    </Badge>
  );
}

/** The fit score as a ring that fills to the score. */
export function ScoreRing({ score, size = 40 }: { score: number; size?: number }) {
  const stroke = size >= 56 ? 5 : 3.5;
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const tone = scoreTone(score);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`Fit score ${score} of 100`}>
      <svg
        width={size}
        height={size}
        className="-rotate-90"
        aria-hidden="true"
        style={score >= 80 ? { filter: "drop-shadow(0 0 5px color-mix(in srgb, var(--tone-green-fg) 45%, transparent))" } : undefined}
      >
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--tone-gray-bg)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`var(--tone-${tone}-fg)`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - score / 100)}
          className="animate-ring"
          style={{ "--ring-length": length } as CSSProperties}
        />
      </svg>
      <span className={cn("absolute inset-0 grid place-items-center font-semibold tabular-nums", size >= 56 ? "text-lg" : "text-[13px]")}>
        <span className="sr-only">Fit score </span>
        {score}
      </span>
    </div>
  );
}

const NOISE = /\b(the|inc|ltd|llc|gmbh|ag|sa|sas|bv|plc|group|limited|sp|z|o\.?o)\b\.?/gi;

/** A company's initials on a colour of its own, the same every time. */
export function CompanyAvatar({ company, size = 36 }: { company: string; size?: number }) {
  const words = company.replace(NOISE, " ").split(/[\s\-–&/.,]+/).filter((w) => /\p{L}|\d/u.test(w));
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? company).slice(0, 2)).toUpperCase();
  let hash = 0;
  for (const ch of company) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-lg text-[12px] font-bold tracking-wide ring-1 ring-inset"
      style={
        {
          width: size,
          height: size,
          color: `oklch(0.82 0.11 ${hue})`,
          background: `oklch(0.7 0.12 ${hue} / 0.16)`,
          "--tw-ring-color": `oklch(0.75 0.12 ${hue} / 0.25)`,
        } as CSSProperties
      }
    >
      {initials}
    </span>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex animate-rise flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[30px] leading-tight font-bold tracking-tight">{title}</h1>
        {description && <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

/** A number to see at a glance, with its icon, a hint, and a link to where those jobs are. */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = "blue",
  href,
  index = 0,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  href?: string;
  index?: number;
}) {
  const tile = (
    <Card
      size="sm"
      className={cn("relative h-full animate-rise overflow-hidden transition-[translate,box-shadow] duration-200", href && "group-hover/tile:-translate-y-0.5 group-hover/tile:ring-foreground/20")}
      style={stagger(index)}
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, var(--tone-${tone}-fg), transparent)` }} />
      <span aria-hidden="true" className="pointer-events-none absolute -top-12 -right-10 size-32 rounded-full blur-2xl" style={{ background: `var(--tone-${tone}-bg)` }} />
      <CardHeader className="relative gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <CardDescription className="font-medium">{label}</CardDescription>
          <span className={cn("grid size-8 place-items-center rounded-lg", TONES[tone])}>
            <Icon className="size-4" aria-hidden="true" />
          </span>
        </div>
        <CardTitle className="font-heading text-[32px] leading-none font-bold tabular-nums group-data-[size=sm]/card:text-[32px]">{value}</CardTitle>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardHeader>
    </Card>
  );
  const box = "group/tile flex-[1_1_190px] rounded-xl";
  return href ? (
    <ListLink href={href} className={cn(box, "outline-none focus-visible:ring-3 focus-visible:ring-ring/50")}>
      {tile}
    </ListLink>
  ) : (
    <div className={box}>{tile}</div>
  );
}

/** A titled card. `flush` drops the content padding so a table can run edge to edge. */
export function Panel({
  title,
  description,
  action,
  children,
  className,
  flush = false,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <Card className={cn("animate-rise gap-3", className)}>
      {(title || description || action) && (
        <CardHeader>
          {title && <CardTitle className="font-semibold">{title}</CardTitle>}
          {description && <CardDescription>{description}</CardDescription>}
          {action && <CardAction>{action}</CardAction>}
        </CardHeader>
      )}
      <CardContent className={cn(flush && "px-0")}>{children}</CardContent>
    </Card>
  );
}

export function EmptyNote({ title, icon: Icon, children }: { title: string; icon?: LucideIcon; children?: ReactNode }) {
  return (
    <Empty className="flex-none rounded-lg border border-dashed py-10">
      <EmptyHeader>
        {Icon && (
          <EmptyMedia variant="icon">
            <Icon aria-hidden="true" />
          </EmptyMedia>
        )}
        <EmptyTitle className="text-sm font-semibold">{title}</EmptyTitle>
        {children && <EmptyDescription>{children}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  );
}

export function Notice({ tone = "blue", children }: { tone?: "blue" | "orange" | "green" | "red"; children: ReactNode }) {
  const Icon = tone === "orange" || tone === "red" ? TriangleAlert : Info;
  return (
    <Alert className={cn("animate-rise border-0", TONES[tone])}>
      <Icon aria-hidden="true" />
      <AlertDescription className="text-inherit">{children}</AlertDescription>
    </Alert>
  );
}

/** Stands in for a page while its data comes. */
export function PageLoading({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} description="Loading…" />
      <div className="flex flex-wrap gap-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[112px] flex-[1_1_190px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </>
  );
}

/** Opens a posting or another outside page in a new tab without giving it a handle on this one. */
export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "link" }), "h-auto p-0", className)}>
      {children}
    </a>
  );
}
