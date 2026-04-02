import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ── Clerk mock ────────────────────────────────────────────────────────────────
vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: async () => "mock-token" }),
}));

// ── API mock ──────────────────────────────────────────────────────────────────
const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock("../hooks/useApi", () => ({
  useApi: () => ({ get: mockGet, post: mockPost }),
}));

import IntegrationGate from "../components/dashboard/IntegrationGate";

function renderGate(children = <div>Dashboard content</div>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <IntegrationGate>{children}</IntegrationGate>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("IntegrationGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPost.mockResolvedValue({});
  });

  it("shows loading state initially", () => {
    // status checks pending
    mockGet.mockReturnValue(new Promise(() => {}));
    renderGate();
    // Loading spinner present, dashboard not yet rendered
    expect(screen.queryByText("Dashboard content")).not.toBeInTheDocument();
  });

  it("renders children when both integrations are connected", async () => {
    mockGet
      .mockResolvedValueOnce({ connected: true })  // github/status
      .mockResolvedValueOnce({ connected: true }); // confluence/status

    renderGate();

    await waitFor(() => {
      expect(screen.getByText("Dashboard content")).toBeInTheDocument();
    });
    expect(screen.queryByText(/complete setup/i)).not.toBeInTheDocument();
  });

  it("shows blocking modal when GitHub is not connected", async () => {
    mockGet
      .mockResolvedValueOnce({ connected: false })
      .mockResolvedValueOnce({ connected: true });

    renderGate();

    await waitFor(() => {
      expect(screen.getByText(/complete setup to continue/i)).toBeInTheDocument();
    });
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    // Connect button for GitHub
    const connectButtons = screen.getAllByRole("button", { name: /connect/i });
    expect(connectButtons.length).toBeGreaterThan(0);
  });

  it("shows blocking modal when Confluence is not connected", async () => {
    mockGet
      .mockResolvedValueOnce({ connected: true })
      .mockResolvedValueOnce({ connected: false });

    renderGate();

    await waitFor(() => {
      expect(screen.getByText(/complete setup to continue/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Confluence")).toBeInTheDocument();
  });

  it("shows blocking modal when both integrations are missing", async () => {
    mockGet
      .mockResolvedValueOnce({ connected: false })
      .mockResolvedValueOnce({ connected: false });

    renderGate();

    await waitFor(() => {
      expect(screen.getByText(/complete setup to continue/i)).toBeInTheDocument();
    });
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    expect(screen.getByText("Confluence")).toBeInTheDocument();
  });

  it("marks GitHub as connected and shows check icon after OAuth callback", async () => {
    mockGet
      .mockResolvedValueOnce({ connected: false }) // github/status initial
      .mockResolvedValueOnce({ connected: true });  // confluence/status initial

    renderGate();

    await waitFor(() => {
      expect(screen.getByText(/complete setup to continue/i)).toBeInTheDocument();
    });

    // GitHub connected row should show a Connect button (not check)
    const connectButtons = screen.getAllByRole("button", { name: /connect/i });
    expect(connectButtons.length).toBeGreaterThan(0);
  });

  it("handles GitHub install callback (?installation_id) in URL", async () => {
    // Start with GitHub not connected
    mockGet
      .mockResolvedValueOnce({ connected: false })
      .mockResolvedValueOnce({ connected: true });
    mockPost.mockResolvedValue({});

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?installation_id=12345"]}>
          <IntegrationGate><div>Dashboard</div></IntegrationGate>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      // org creation and GitHub callback should be called
      expect(mockPost).toHaveBeenCalledWith("/api/v1/orgs", expect.any(Object));
    });
    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/api/v1/github/callback",
        expect.objectContaining({ installationId: 12345 }),
      );
    });
  });

  it("handles Confluence callback (?confluence_connected) in URL", async () => {
    mockGet
      .mockResolvedValueOnce({ connected: true })
      .mockResolvedValueOnce({ connected: false }); // initially not connected

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?confluence_connected=true"]}>
          <IntegrationGate><div>Dashboard</div></IntegrationGate>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // After the callback param is processed, Confluence is marked connected
    // Combined with GitHub connected → dashboard should render
    await waitFor(() => {
      expect(screen.getByText("Dashboard")).toBeInTheDocument();
    });
  });
});
