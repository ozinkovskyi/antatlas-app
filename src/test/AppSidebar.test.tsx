import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";

// AppSidebar smoke tests. Pinned in response to the Option D refactor
// adding a new "Coverage gaps" nav item between Freshness and Review
// queue (formerly named "Undocumented" — renamed when the surface
// gained multiple coverage-gap kinds).
// Goal is regression prevention on the nav structure — order, routes,
// active-state highlighting, beta badges — not deep behaviour. The
// sidebar otherwise has no test coverage.

import AppSidebar from "../components/dashboard/AppSidebar";

// M2 — Architecture + Feature trails are gated by `VITE_SHOW_PLACEHOLDER_NAV`
// which is unset in the test env (and prod), so they don't render. The
// β-badge test that asserted on them was removed for the same reason.
// 2026-05-16 — Limitations is gated the same way (transparency page is
// useful internally but premature to surface to pilot users).
const NAV_EXPECTED = [
  { href: "/dashboard", label: "Freshness" },
  { href: "/dashboard/queue", label: "My queue" },
  { href: "/dashboard/coverage-gaps", label: "Coverage gaps" },
  { href: "/dashboard/review", label: "Review queue" },
  { href: "/dashboard/settings", label: "Settings" },
] as const;

function renderSidebar(opts: { collapsed?: boolean; pathname?: string } = {}) {
  return render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[opts.pathname ?? "/dashboard"]}>
        <AppSidebar collapsed={opts.collapsed ?? false} onToggle={vi.fn()} />
      </MemoryRouter>
    </TooltipProvider>,
  );
}

describe("AppSidebar — nav structure", () => {
  it("renders every expected nav item with the correct label and href", () => {
    renderSidebar();
    for (const item of NAV_EXPECTED) {
      const link = screen.getByRole("link", { name: new RegExp(item.label, "i") });
      expect(link.getAttribute("href")).toBe(item.href);
    }
  });

  it("My queue + Coverage gaps + Review queue sit between Freshness and Settings in order", () => {
    renderSidebar();
    const links = screen.getAllByRole("link");
    const labels = links.map((l) => l.textContent?.replace(/β/, "").trim() ?? "");
    const freshnessIdx = labels.findIndex((l) => l === "Freshness");
    const queueIdx = labels.findIndex((l) => l === "My queue");
    const gapsIdx = labels.findIndex((l) => l === "Coverage gaps");
    const reviewIdx = labels.findIndex((l) => l === "Review queue");
    expect(queueIdx).toBe(freshnessIdx + 1);
    expect(gapsIdx).toBe(queueIdx + 1);
    expect(reviewIdx).toBe(gapsIdx + 1);
  });

  it("active-state highlighting picks the Coverage gaps item when on /dashboard/coverage-gaps", () => {
    renderSidebar({ pathname: "/dashboard/coverage-gaps" });
    const gapsLink = screen.getByRole("link", { name: /Coverage gaps/i });
    expect(gapsLink.className).toContain("border-accent");
    // Sibling Freshness link should NOT carry the active border-accent.
    const freshnessLink = screen.getByRole("link", { name: /^Freshness$/i });
    expect(freshnessLink.className).not.toContain("border-accent");
  });

  it("Freshness highlights only on exact /dashboard, not on /dashboard/coverage-gaps (specific-route guard)", () => {
    // The Freshness item uses an exact-match check (location.pathname === "/dashboard")
    // because every other dashboard item starts with /dashboard/. Without that guard
    // Freshness would always look active. Pin the guard.
    renderSidebar({ pathname: "/dashboard/coverage-gaps" });
    const freshnessLink = screen.getByRole("link", { name: /^Freshness$/i });
    expect(freshnessLink.className).not.toContain("border-accent");
  });

it("collapsed mode hides text labels (icons + title-attribute remain so the rail is still navigable)", () => {
    renderSidebar({ collapsed: true });
    const link = screen.getByRole("link", { name: /Freshness/i });
    // Label text inside the link is hidden when collapsed; only the
    // accessible name from `title` survives. The label span isn't rendered.
    expect(link.querySelector("span")).toBeNull();
    expect(link.getAttribute("title")).toBe("Freshness");
  });

  it("does not render a GitHub footer link (removed 2026-05-16)", () => {
    // Regression guard: the footer used to render an external github.com
    // link when the org had GitHub connected. Removed per user feedback —
    // pin the removal so a future PR can't reintroduce it without intent.
    const { container } = renderSidebar();
    const ghLinks = container.querySelectorAll('a[href^="https://github.com/"]');
    expect(ghLinks).toHaveLength(0);
  });
});
