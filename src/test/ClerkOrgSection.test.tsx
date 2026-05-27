import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// L2 — ClerkOrgSection lets Owners link their AntAtlas Org to a Clerk Org.
// Test pins:
//   • Hidden entirely for non-Owners (defense-in-depth UX)
//   • "Linked" state shows the clerkOrgId verbatim
//   • "Unlinked" state shows dropdown populated from useOrganizationList
//   • Submit fires the mutation with the picked org id
//   • Empty Clerk-orgs state nudges user to the Clerk dashboard

const mockUseMe = vi.fn();
const mockUseOrganizationList = vi.fn();
const mockLinkMutate = vi.fn();
const mockToast = vi.fn();

vi.mock("@/hooks/useMe", () => ({ useMe: () => mockUseMe() }));
vi.mock("@clerk/clerk-react", () => ({
  useOrganizationList: (params: unknown) => mockUseOrganizationList(params),
}));
vi.mock("@/hooks/useLinkClerkOrg", () => ({
  useLinkClerkOrg: () => ({
    mutate: mockLinkMutate,
    isPending: false,
  }),
}));
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

import { ClerkOrgSection } from "../components/settings/ClerkOrgSection";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ClerkOrgSection — visibility gate", () => {
  it("renders nothing for Approver", () => {
    mockUseMe.mockReturnValue({
      data: {
        org: { id: "o-1", name: "Acme", clerkOrgId: null },
        membership: { role: "Approver" },
      },
    });
    mockUseOrganizationList.mockReturnValue({
      isLoaded: true,
      userMemberships: { data: [] },
    });
    const { container } = render(<ClerkOrgSection />);
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing for Viewer", () => {
    mockUseMe.mockReturnValue({
      data: {
        org: { id: "o-1", name: "Acme", clerkOrgId: null },
        membership: { role: "Viewer" },
      },
    });
    mockUseOrganizationList.mockReturnValue({
      isLoaded: true,
      userMemberships: { data: [] },
    });
    const { container } = render(<ClerkOrgSection />);
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when membership is undefined (orphan account)", () => {
    mockUseMe.mockReturnValue({
      data: {
        org: { id: "o-1", name: "Acme", clerkOrgId: null },
        membership: undefined,
      },
    });
    mockUseOrganizationList.mockReturnValue({ isLoaded: true, userMemberships: { data: [] } });
    const { container } = render(<ClerkOrgSection />);
    expect(container.firstChild).toBeNull();
  });
});

describe("ClerkOrgSection — linked state", () => {
  beforeEach(() => {
    mockUseMe.mockReturnValue({
      data: {
        org: { id: "o-1", name: "Acme", clerkOrgId: "org_clerk_xyz" },
        membership: { role: "Owner" },
      },
    });
    mockUseOrganizationList.mockReturnValue({ isLoaded: true, userMemberships: { data: [] } });
  });

  it("renders the linked view with the Clerk org id verbatim", () => {
    render(<ClerkOrgSection />);
    expect(screen.getByTestId("clerk-org-section")).toBeInTheDocument();
    expect(screen.getByTestId("clerk-org-linked")).toBeInTheDocument();
    expect(screen.getByText("org_clerk_xyz")).toBeInTheDocument();
  });

  it("does NOT show the unlinked form when already linked", () => {
    render(<ClerkOrgSection />);
    expect(screen.queryByTestId("clerk-org-form")).not.toBeInTheDocument();
    expect(screen.queryByTestId("clerk-org-select")).not.toBeInTheDocument();
  });
});

describe("ClerkOrgSection — unlinked state", () => {
  beforeEach(() => {
    mockUseMe.mockReturnValue({
      data: {
        org: { id: "o-1", name: "Acme", clerkOrgId: null },
        membership: { role: "Owner" },
      },
    });
  });

  it("shows the loading state while Clerk SDK isn't ready", () => {
    mockUseOrganizationList.mockReturnValue({ isLoaded: false, userMemberships: { data: [] } });
    render(<ClerkOrgSection />);
    expect(screen.getByTestId("clerk-org-loading")).toBeInTheDocument();
  });

  it("shows the empty state with a Clerk dashboard link when user has no Clerk orgs", () => {
    mockUseOrganizationList.mockReturnValue({ isLoaded: true, userMemberships: { data: [] } });
    render(<ClerkOrgSection />);
    const empty = screen.getByTestId("clerk-org-empty");
    expect(empty).toBeInTheDocument();
    expect(empty.querySelector("a")?.getAttribute("href")).toBe(
      "https://dashboard.clerk.com/",
    );
  });

  it("renders one <option> per Clerk org membership with role hint", () => {
    mockUseOrganizationList.mockReturnValue({
      isLoaded: true,
      userMemberships: {
        data: [
          {
            organization: { id: "org_clerk_1", name: "Triumph Inc." },
            role: "admin",
          },
          {
            organization: { id: "org_clerk_2", name: "Side Project" },
            role: "basic_member",
          },
        ],
      },
    });
    render(<ClerkOrgSection />);
    const select = screen.getByTestId("clerk-org-select");
    const options = select.querySelectorAll("option");
    // First option is the placeholder.
    expect(options).toHaveLength(3);
    expect(options[1]?.textContent).toMatch(/Triumph Inc\..*admin/);
    expect(options[2]?.textContent).toMatch(/Side Project.*basic_member/);
  });

  it("link button is disabled until an org is selected", () => {
    mockUseOrganizationList.mockReturnValue({
      isLoaded: true,
      userMemberships: {
        data: [{ organization: { id: "org_clerk_1", name: "Acme" }, role: "admin" }],
      },
    });
    render(<ClerkOrgSection />);
    const button = screen.getByTestId("clerk-org-link-button");
    expect(button).toBeDisabled();
  });

  it("fires the link mutation with the selected clerkOrgId on submit", async () => {
    mockUseOrganizationList.mockReturnValue({
      isLoaded: true,
      userMemberships: {
        data: [{ organization: { id: "org_clerk_picked", name: "Acme" }, role: "admin" }],
      },
    });
    render(<ClerkOrgSection />);

    fireEvent.change(screen.getByTestId("clerk-org-select"), {
      target: { value: "org_clerk_picked" },
    });
    fireEvent.click(screen.getByTestId("clerk-org-link-button"));

    await waitFor(() => {
      expect(mockLinkMutate).toHaveBeenCalledWith(
        { clerkOrgId: "org_clerk_picked" },
        expect.any(Object),
      );
    });
  });

  it("toast on success with friendly copy", async () => {
    mockUseOrganizationList.mockReturnValue({
      isLoaded: true,
      userMemberships: {
        data: [{ organization: { id: "org_clerk_x", name: "Acme" }, role: "admin" }],
      },
    });
    // Drive onSuccess synchronously.
    mockLinkMutate.mockImplementation((_payload: unknown, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });

    render(<ClerkOrgSection />);
    fireEvent.change(screen.getByTestId("clerk-org-select"), {
      target: { value: "org_clerk_x" },
    });
    fireEvent.click(screen.getByTestId("clerk-org-link-button"));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Linked" }),
      );
    });
  });

  it("toast on error surfaces backend message", async () => {
    mockUseOrganizationList.mockReturnValue({
      isLoaded: true,
      userMemberships: {
        data: [{ organization: { id: "org_clerk_x", name: "Acme" }, role: "admin" }],
      },
    });
    mockLinkMutate.mockImplementation((_payload: unknown, opts?: { onError?: (err: unknown) => void }) => {
      opts?.onError?.({
        body: { error: "NOT_ADMIN_OF_CLERK_ORG", message: "You must be admin." },
      });
    });

    render(<ClerkOrgSection />);
    fireEvent.change(screen.getByTestId("clerk-org-select"), {
      target: { value: "org_clerk_x" },
    });
    fireEvent.click(screen.getByTestId("clerk-org-link-button"));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Couldn't link",
          description: "You must be admin.",
          variant: "destructive",
        }),
      );
    });
  });
});
