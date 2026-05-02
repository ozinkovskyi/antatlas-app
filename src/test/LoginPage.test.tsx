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
