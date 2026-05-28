// Frontend feature config — single source of truth for which tabs and
// sub-features ship in the current build.
//
// Design notes (best practices):
//
//   1. Hierarchical: top-level entry is a TAB, each tab carries its own
//      visibility + nested feature toggles. Adding a tab = one entry;
//      adding a sub-feature inside a tab = one nested entry.
//   2. Data-driven: tab metadata (label, route, icon, beta) lives here
//      so consumers (sidebar, breadcrumbs, command palette) derive the
//      same array from one place — no duplication.
//   3. Typed via `as const satisfies …`: TAB_KEY autocomplete + compile-
//      time validation of every entry's shape. Misspelled keys do not
//      compile.
//   4. Static: editing this file + rebuild is the only way to flip a
//      flag. Per-org / per-deploy / ops-controlled gating lives in the
//      backend feature-toggle system (ADR-004) — NOT here.
//   5. No env vars, no API, no localStorage. Predictable bundles.
//
// When to use this vs ADR-004 backend toggles:
//   - This file: "is the Architecture tab in the v0.12 release scope?"
//   - Backend:   "is this tenant on the pilot tier with Architecture
//                 access?"  /  "is ENABLE_CONFLUENCE_DRAFT_WRITEBACK on
//                 in prod-eu-west?"

import {
  Activity,
  BookOpen,
  GitBranch,
  Info,
  Inbox,
  ListChecks,
  Map,
  Settings,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface FeatureToggle {
  visible: boolean;
  description?: string;
  // Best-practice hygiene fields. Optional today; promote to required
  // for any toggle expected to live > 1 release.
  sunset?: string;     // ISO date — when to remove the toggle + dead branch.
  owner?: string;      // Team / DRI who can answer "is this still needed?"
}

export interface TabConfig {
  visible: boolean;
  label: string;
  route: string;
  icon: LucideIcon;
  beta?: boolean;
  description?: string;
  features: Record<string, FeatureToggle>;
}

// Insertion order = render order in the sidebar. Modern JS preserves
// string-key order, so the object is the source of truth without a
// separate `order` field.
export const TABS = {
  freshness: {
    visible: true,
    label: "Freshness",
    route: "/dashboard",
    icon: Activity,
    description: "Doc freshness dashboard — drift, staleness, proposals.",
    features: {},
  },
  queue: {
    visible: false,
    label: "My queue",
    route: "/dashboard/queue",
    icon: ListChecks,
    description: "Proposals + decisions assigned to me.",
    features: {},
  },
  coverageGaps: {
    visible: true,
    label: "Coverage gaps",
    route: "/dashboard/coverage-gaps",
    icon: BookOpen,
    description: "Code surfaces with no doc coverage.",
    features: {},
  },
  review: {
    visible: true,
    label: "Review queue",
    route: "/dashboard/review",
    icon: Inbox,
    description: "Auto-linked matches awaiting human review.",
    features: {},
  },
  architecture: {
    visible: false,
    label: "Architecture",
    route: "/dashboard/architecture",
    icon: Map,
    beta: true,
    description: "Service architecture map (Colony canvas).",
    features: {},
  },
  trails: {
    visible: false,
    label: "Feature trails",
    route: "/dashboard/trails",
    icon: GitBranch,
    beta: true,
    description: "Feature trails — commit history → doc impact.",
    features: {},
  },
  limitations: {
    visible: false,
    label: "Limitations",
    route: "/dashboard/limitations",
    icon: Info,
    description: "Transparency page — known gaps and trust caveats.",
    features: {},
  },
  settings: {
    visible: true,
    label: "Settings",
    route: "/dashboard/settings",
    icon: Settings,
    description: "Org settings — connections, ownership, freshness tuning.",
    features: {
      slack:           { visible: true, description: "Slack webhook integration card." },
      champions:       { visible: true, description: "Service-ownership champions." },
      freshnessConfig: { visible: true, description: "Per-org freshness algorithm tuning." },
      llmFeatures:     { visible: true, description: "LLM consent + budget controls." },
      retention:       { visible: true, description: "Data retention TTL controls." },
    },
  },
} as const satisfies Record<string, TabConfig>;

export type TabKey = keyof typeof TABS;
export type FeatureKey<T extends TabKey> = keyof (typeof TABS)[T]["features"] & string;

// Single-tab visibility check.
export function isTabVisible(tab: TabKey): boolean {
  return TABS[tab].visible;
}

// Nested-feature visibility check. Compile-time-checked feature key per
// tab — `isFeatureEnabled("settings", "wat")` won't typecheck.
export function isFeatureEnabled<T extends TabKey>(tab: T, feature: FeatureKey<T>): boolean {
  const f = (TABS[tab].features as Record<string, FeatureToggle>)[feature];
  return f?.visible ?? false;
}

// Sidebar / command-palette / breadcrumbs all use this. Returns tabs in
// declaration order, hidden ones filtered out, render-ready fields only
// (no nested `features` payload).
export interface VisibleTab {
  key: TabKey;
  to: string;
  label: string;
  icon: LucideIcon;
  beta: boolean;
}

export function getVisibleTabs(): VisibleTab[] {
  return (Object.entries(TABS) as Array<[TabKey, TabConfig]>)
    .filter(([, tab]) => tab.visible)
    .map(([key, tab]) => ({
      key,
      to: tab.route,
      label: tab.label,
      icon: tab.icon,
      beta: tab.beta ?? false,
    }));
}

export function getTabConfig<T extends TabKey>(tab: T): (typeof TABS)[T] {
  return TABS[tab];
}
