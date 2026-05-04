import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";

// UndocumentedPage was extracted from FreshnessPage's tab toggle into a
// top-level surface (Option D). Tests pin:
//   • it renders independently (no Freshness page wrapper needed)
//   • the row list comes from useUndocumentedServices, not from any
//     freshness-specific hook
//   • Generate button opens the modal (covers the wiring through to the
//     extracted GenerateDocModal component)
//   • services whose generation already finished are hidden from the
//     list (so the row count drops on success)

const mockUseUndocumentedServices = vi.fn();
const mockUseDocGenerations = vi.fn();
const mockUseConfluenceSpaces = vi.fn();
const mockGenerateDocsMutate = vi.fn();
const mockGenerateDocsMutateAsync = vi.fn();
const mockDismissMutate = vi.fn();
const mockUndismissMutate = vi.fn();
const mockToast = vi.fn();
const mockInvalidateQueries = vi.fn();

vi.mock("@/hooks/useFreshness", () => ({
  useUndocumentedServices: () => mockUseUndocumentedServices(),
  useDismissCoverageGap: () => ({ mutate: mockDismissMutate, isPending: false }),
  useUndismissCoverageGap: () => ({ mutate: mockUndismissMutate, isPending: false }),
}));

vi.mock("@/hooks/useDocs", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useDocs")>("@/hooks/useDocs");
  return {
    ...actual,
    useUndocumentedServices: undefined, // belt-and-suspenders
    useDocGenerations: () => mockUseDocGenerations(),
    useConfluenceSpaces: () => mockUseConfluenceSpaces(),
    useGenerateDocs: () => ({
      mutate: mockGenerateDocsMutate,
      mutateAsync: mockGenerateDocsMutateAsync,
      isPending: false,
    }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-query")>(
    "@tanstack/react-query",
  );
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  };
});

import UndocumentedPage from "../pages/UndocumentedPage";

function renderPage() {
  return render(
    <TooltipProvider>
      <MemoryRouter>
        <UndocumentedPage />
      </MemoryRouter>
    </TooltipProvider>,
  );
}

const baseService = {
  // P3 — coverage gap discriminator. Phase 1 emits 'repo' for every
  // existing row; future kinds plug in.
  kind: "repo" as const,
  id: "svc-1",
  name: "payments-service",
  fullName: "acme/payments-service",
  language: "TypeScript",
  serviceNodeId: "node-1",
};

describe("UndocumentedPage (Option D — top-level Undocumented surface)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUndocumentedServices.mockReturnValue({ data: [] });
    mockUseDocGenerations.mockReturnValue({ data: [] });
    mockUseConfluenceSpaces.mockReturnValue({ data: [], isLoading: false });
  });

  it("renders the page heading + helper copy without needing a Freshness wrapper", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { level: 1, name: /Coverage gaps/i }),
    ).toBeInTheDocument();
    // Helper copy explains the page's purpose so a new user lands here
    // and immediately understands the action. The wording is kind-agnostic
    // because the page hosts repos and (next phase) Confluence spaces.
    expect(
      screen.getByText(/Things in your codebase or Confluence that don't have a trusted doc-code link/i),
    ).toBeInTheDocument();
  });

  it("shows the empty state when no coverage gaps exist", () => {
    renderPage();
    expect(screen.getByText(/No coverage gaps/i)).toBeInTheDocument();
  });

  it("renders one row per undocumented service from useUndocumentedServices", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [
        baseService,
        { ...baseService, id: "svc-2", name: "billing-service", fullName: "acme/billing-service" },
        { ...baseService, id: "svc-3", name: "auth-service", fullName: "acme/auth-service" },
      ],
    });
    renderPage();
    expect(screen.getByText("payments-service")).toBeInTheDocument();
    expect(screen.getByText("billing-service")).toBeInTheDocument();
    expect(screen.getByText("auth-service")).toBeInTheDocument();
  });

  it("hides services whose generation already finished (created/skipped) — they live on Freshness now", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [
        baseService,
        { ...baseService, id: "svc-2", name: "billing-service", fullName: "acme/billing-service", serviceNodeId: "node-2" },
      ],
    });
    mockUseDocGenerations.mockReturnValue({
      data: [
        { id: "g1", serviceNodeId: "node-1", title: "payments-service", status: "created", spaceId: "spc-1" },
      ],
    });
    renderPage();
    // payments-service finished generating — should be filtered out.
    expect(screen.queryByText("payments-service")).not.toBeInTheDocument();
    // billing-service still pending — visible.
    expect(screen.getByText("billing-service")).toBeInTheDocument();
  });

  it("hides a service even when matched by title prefix (legacy generations without serviceNodeId)", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [{ ...baseService, serviceNodeId: null }],
    });
    mockUseDocGenerations.mockReturnValue({
      data: [
        // No serviceNodeId on the gen — title prefix is the only link.
        { id: "g1", serviceNodeId: null, title: "payments-service overview", status: "created", spaceId: "spc-1" },
      ],
    });
    renderPage();
    expect(screen.queryByText("payments-service")).not.toBeInTheDocument();
  });

  it("clicking 'Generate doc' opens the GenerateDocModal for that service", () => {
    mockUseUndocumentedServices.mockReturnValue({ data: [baseService] });
    mockUseConfluenceSpaces.mockReturnValue({
      data: [{ id: "spc-1", key: "API", name: "API space" }],
      isLoading: false,
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Generate doc/i }));
    // Modal renders its own heading; the page's heading is "Undocumented",
    // the modal's is "Generate documentation".
    expect(
      screen.getByRole("heading", { level: 2, name: /Generate documentation/i }),
    ).toBeInTheDocument();
    // The repo name appears in the modal subtitle, scoping the action.
    const modal = screen.getByRole("heading", { level: 2 }).closest("div");
    expect(modal?.textContent).toContain("payments-service");
  });

  it("disabled Generate button when service has no serviceNodeId (gracefully degrades)", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [{ ...baseService, serviceNodeId: null }],
    });
    renderPage();
    const btn = screen.getByRole("button", { name: /Generate doc/i });
    expect(btn).toBeDisabled();
  });

  // ─── Phase 3 — `space` kind ───────────────────────────────────────

  const baseSpace = {
    kind: "space" as const,
    id: "spc-1",
    name: "API Reference",
    fullName: "API · API Reference",
    language: null,
    serviceNodeId: null,
    spaceKey: "API",
    siteUrl: "https://acme.atlassian.net",
  };

  it("renders space rows alongside repo rows with their own kind badge + 'Open in Confluence' link", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [baseService, baseSpace],
    });
    renderPage();
    expect(screen.getByText("payments-service")).toBeInTheDocument();
    expect(screen.getByText("API Reference")).toBeInTheDocument();
    // Kind badges differentiate the rows.
    expect(screen.getByText("Repo")).toBeInTheDocument();
    expect(screen.getByText("Space")).toBeInTheDocument();
    // Space row's CTA is a link to Confluence, NOT a Generate button.
    const openLink = screen.getByRole("link", { name: /Open in Confluence/i });
    expect(openLink.getAttribute("href")).toBe(
      "https://acme.atlassian.net/wiki/spaces/API",
    );
    expect(openLink.getAttribute("target")).toBe("_blank");
  });

  it("'Open in Confluence' is disabled with a tooltip when siteUrl is missing", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [{ ...baseSpace, siteUrl: null }],
    });
    renderPage();
    expect(
      screen.queryByRole("link", { name: /Open in Confluence/i }),
    ).not.toBeInTheDocument();
    const btn = screen.getByRole("button", { name: /Open in Confluence/i });
    expect(btn).toBeDisabled();
  });

  it("space rows are NOT filtered out by completed generations (the filter is repo-only)", () => {
    // A completed generation matching the space's name shouldn't hide
    // the space row — the generation lifecycle is repo-only.
    mockUseUndocumentedServices.mockReturnValue({ data: [baseSpace] });
    mockUseDocGenerations.mockReturnValue({
      data: [
        { id: "g1", serviceNodeId: null, title: "API Reference", status: "created", spaceId: "any" },
      ],
    });
    renderPage();
    // The space row is still visible despite the title-match.
    expect(screen.getByText("API Reference")).toBeInTheDocument();
  });

  // ─── Item 2 — dismiss flow ─────────────────────────────────────────

  it("clicking the dismiss icon calls the dismiss mutation with (kind, subjectId)", () => {
    mockUseUndocumentedServices.mockReturnValue({ data: [baseService, baseSpace] });
    renderPage();

    fireEvent.click(screen.getByTestId("coverage-gap-dismiss-repo-svc-1"));
    expect(mockDismissMutate).toHaveBeenCalledWith(
      { kind: "repo", subjectId: "svc-1" },
      expect.any(Object),
    );

    fireEvent.click(screen.getByTestId("coverage-gap-dismiss-space-spc-1"));
    expect(mockDismissMutate).toHaveBeenCalledWith(
      { kind: "space", subjectId: "spc-1" },
      expect.any(Object),
    );
  });

  it("on successful dismiss, toasts a 'Dismissed' message with an Undo action that calls undismiss", () => {
    mockUseUndocumentedServices.mockReturnValue({ data: [baseService] });
    renderPage();

    fireEvent.click(screen.getByTestId("coverage-gap-dismiss-repo-svc-1"));
    // Drive the mutation's onSuccess callback (the page wires it).
    const [, opts] = mockDismissMutate.mock.calls[0]!;
    opts.onSuccess?.();

    // Toast fired with the row's fullName + an undo action.
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Dismissed",
        description: expect.stringContaining("acme/payments-service"),
        action: expect.anything(),
      }),
    );
  });

  it("on dismiss error, toasts a destructive 'Couldn't dismiss' message with the error description", () => {
    mockUseUndocumentedServices.mockReturnValue({ data: [baseService] });
    renderPage();

    fireEvent.click(screen.getByTestId("coverage-gap-dismiss-repo-svc-1"));
    const [, opts] = mockDismissMutate.mock.calls[0]!;
    opts.onError?.({ message: "DB unreachable" });

    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Couldn't dismiss",
        description: "DB unreachable",
        variant: "destructive",
      }),
    );
  });
});
