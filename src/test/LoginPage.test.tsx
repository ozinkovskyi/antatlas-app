import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// ── Clerk mock ────────────────────────────────────────────────────────────────
const mockNavigate = vi.fn();
vi.mock("react-router-dom", async (importOriginal) => {
  const real = await importOriginal<typeof import("react-router-dom")>();
  return { ...real, useNavigate: () => mockNavigate };
});

const mockSetActive = vi.fn();
const mockCreate = vi.fn();
const mockPrepareSecondFactor = vi.fn();
const mockAttemptSecondFactor = vi.fn();
const mockSignOut = vi.fn();
const mockClerkSession: { session: { tasks?: { key: string }[]; status?: string } | null } = {
  session: null,
};

vi.mock("@clerk/clerk-react", () => ({
  useSignIn: () => ({
    isLoaded: true,
    signIn: {
      create: mockCreate,
      prepareSecondFactor: mockPrepareSecondFactor,
      attemptSecondFactor: mockAttemptSecondFactor,
    },
    setActive: mockSetActive,
  }),
  // LoginPage uses useApi (which calls useAuth) for the post-login GitHub
  // status check that drives /onboarding vs /dashboard. We stub useAuth so
  // useApi can destructure.
  useAuth: () => ({ getToken: async () => "test-token", isLoaded: true, isSignedIn: false }),
  // S1.fix — LoginPage now reads useClerk().session to detect Clerk
  // session-task blockers (e.g. "choose-organization") and useClerk().
  // signOut() to recover from "Session already exists" 400s.
  useClerk: () => ({
    get session() {
      return mockClerkSession.session;
    },
    signOut: mockSignOut,
  }),
}));

// LoginPage's navigateAfterAuth() reads /api/v1/github/status to decide
// onboarding vs dashboard. Existing tests assert "/dashboard" navigation,
// so we mock useApi to return connected:true. Tests that need the
// onboarding branch can override per-test.
const mockApiGet = vi.fn().mockResolvedValue({ connected: true });
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ get: mockApiGet, post: vi.fn(), put: vi.fn() }),
}));

import LoginPage from "../pages/LoginPage";

function renderLogin() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
}

describe("LoginPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClerkSession.session = null;
  });

  it("renders email and password fields", () => {
    renderLogin();
    expect(screen.getByPlaceholderText("you@company.com")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("••••••••")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("navigates to /dashboard on successful login", async () => {
    mockCreate.mockResolvedValue({ status: "complete", createdSessionId: "sess-1" });
    mockSetActive.mockResolvedValue(undefined);

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith({
        strategy: "password",
        identifier: "user@example.com",
        password: "password123",
      });
      expect(mockSetActive).toHaveBeenCalledWith({ session: "sess-1" });
      expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("shows OTP step when needs_second_factor", async () => {
    mockCreate.mockResolvedValue({ status: "needs_second_factor" });
    mockPrepareSecondFactor.mockResolvedValue(undefined);

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText("000000")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /verify/i })).toBeInTheDocument();
    });
  });

  it("completes OTP verification and navigates to /dashboard", async () => {
    mockCreate.mockResolvedValue({ status: "needs_second_factor" });
    mockPrepareSecondFactor.mockResolvedValue(undefined);
    mockAttemptSecondFactor.mockResolvedValue({ status: "complete", createdSessionId: "sess-2" });
    mockSetActive.mockResolvedValue(undefined);

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => screen.getByPlaceholderText("000000"));

    fireEvent.change(screen.getByPlaceholderText("000000"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: /verify/i }));

    await waitFor(() => {
      expect(mockAttemptSecondFactor).toHaveBeenCalledWith({
        strategy: "email_code",
        code: "123456",
      });
      expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("displays error message on failed sign-in", async () => {
    mockCreate.mockRejectedValue({
      errors: [{ message: "Invalid email or password" }],
    });

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "bad@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "wrongpass" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText("Invalid email or password")).toBeInTheDocument();
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("disables submit button while loading", async () => {
    let resolve: (v: unknown) => void;
    mockCreate.mockReturnValue(new Promise((r) => { resolve = r; }));

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "password" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /signing in/i })).toBeDisabled();
    });

    resolve!({ status: "complete", createdSessionId: "s" });
  });

  it("shows link to sign up page", () => {
    renderLogin();
    expect(screen.getByText(/don't have an account/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign up/i })).toBeInTheDocument();
  });
});

describe("LoginPage — S1 review fix: Clerk session-task blockers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClerkSession.session = null;
  });

  // ADR-001 — AntAtlas doesn't use Clerk Organizations. When a Clerk
  // admin auto-enables the `choose-organization` session task by turning
  // on Organizations in the dashboard, every existing user lands in a
  // pending state we cannot recover from inside AntAtlas. Surface a
  // clear, actionable error pointing the admin at the right toggle.
  it("surfaces an actionable error when sign-in completes but Clerk has a choose-organization task", async () => {
    mockCreate.mockResolvedValue({ status: "complete", createdSessionId: "sess-pending" });
    mockSetActive.mockResolvedValue(undefined);
    mockClerkSession.session = {
      status: "pending",
      tasks: [{ key: "choose-organization" }],
    };

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "password" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText(/choose-organization/i)).toBeInTheDocument();
    });
    // Navigation must NOT happen — the session is blocked.
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("surfaces a generic pending-task error when session is pending without a known task key", async () => {
    mockCreate.mockResolvedValue({ status: "complete", createdSessionId: "sess-unknown" });
    mockSetActive.mockResolvedValue(undefined);
    mockClerkSession.session = {
      status: "pending",
      tasks: [{ key: "some-unknown-task" }],
    };

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "pw" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText(/pending state we can't complete/i)).toBeInTheDocument();
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("recovers from 'Session already exists' by signing out + surfacing the underlying blocker copy", async () => {
    // Clerk returns code=session_exists when a prior pending session is
    // still in the browser. We catch this specifically, call signOut so
    // the next attempt is clean, then point the user at the right fix.
    mockCreate.mockRejectedValue({
      errors: [
        {
          code: "session_exists",
          message: "You're already signed in.",
        },
      ],
    });
    mockSignOut.mockResolvedValue(undefined);
    mockClerkSession.session = {
      status: "pending",
      tasks: [{ key: "choose-organization" }],
    };

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "pw" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalled();
      expect(screen.getByText(/choose-organization/i)).toBeInTheDocument();
    });
  });

  it("recovers from 'Session already exists' with no detectable blocker — generic copy", async () => {
    mockCreate.mockRejectedValue({
      errors: [{ code: "session_exists", message: "You're already signed in." }],
    });
    mockSignOut.mockResolvedValue(undefined);
    // No detectable blocker — session is null after signOut.
    mockClerkSession.session = null;

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "pw" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalled();
      expect(screen.getByText(/stuck.*signed you out/i)).toBeInTheDocument();
    });
  });

  it("happy-path complete + active session navigates as before (no false positive on healthy session)", async () => {
    mockCreate.mockResolvedValue({ status: "complete", createdSessionId: "sess-good" });
    mockSetActive.mockResolvedValue(undefined);
    mockClerkSession.session = {
      status: "active",
      tasks: [],
    };

    renderLogin();
    fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "pw" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
    });
  });
});
