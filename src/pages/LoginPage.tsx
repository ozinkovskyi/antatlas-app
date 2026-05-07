import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSignIn } from "@clerk/clerk-react";
import { useApi } from "@/hooks/useApi";
import { isDemoCredentials, startDemoSession } from "@/lib/demoMode";

export default function LoginPage() {
  const navigate = useNavigate();
  const api = useApi();
  const { signIn, setActive, isLoaded } = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"credentials" | "otp">("credentials");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // After Clerk session is active, decide where to land:
  //   • integrations not yet connected → /onboarding (3-step flow)
  //   • integrations connected         → /dashboard
  // SignupPage already routes to /onboarding directly; LoginPage previously
  // hardcoded /dashboard which skipped onboarding for users who hadn't yet
  // completed it. On status-fetch failure we fall through to /onboarding —
  // safer to repeat onboarding than land in a half-configured dashboard.
  async function navigateAfterAuth() {
    try {
      const status = await api.get<{ connected: boolean }>("/api/v1/github/status");
      navigate(status.connected ? "/dashboard" : "/onboarding");
    } catch {
      navigate("/onboarding");
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Demo-account bypass. Skip Clerk entirely and start a localStorage-backed
    // session that all hooks + the API client recognise as "mock mode". Lands
    // on /onboarding so the user walks the GitHub + Confluence flows visually
    // (every step is a click that flips a flag in the demo session).
    if (isDemoCredentials(email, password)) {
      setLoading(true);
      startDemoSession();
      navigate("/onboarding", { replace: true });
      return;
    }

    if (!isLoaded || !signIn) return;
    setLoading(true);
    setError("");
    try {
      const result = await signIn.create({ strategy: "password", identifier: email, password });
      if (result.status === "complete") {
        await setActive({ session: result.createdSessionId });
        await new Promise((r) => setTimeout(r, 100));
        await navigateAfterAuth();
      } else if (result.status === "needs_second_factor") {
        await signIn.prepareSecondFactor({ strategy: "email_code" });
        setStep("otp");
      } else {
        setError(`Unexpected sign-in status: ${result.status}`);
      }
    } catch (err: unknown) {
      const clerkErr = err as { errors?: { message: string }[] };
      setError(clerkErr.errors?.[0]?.message ?? "Sign in failed. Check your credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoaded || !signIn) return;
    setLoading(true);
    setError("");
    try {
      const result = await signIn.attemptSecondFactor({ strategy: "email_code", code: otp });
      if (result.status === "complete") {
        await setActive({ session: result.createdSessionId });
        await new Promise((r) => setTimeout(r, 100));
        await navigateAfterAuth();
      } else {
        setError(`Unexpected status: ${result.status}`);
      }
    } catch (err: unknown) {
      const clerkErr = err as { errors?: { message: string }[] };
      setError(clerkErr.errors?.[0]?.message ?? "Invalid code. Try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="surface-card p-6">
      <h2 className="text-base font-semibold text-card-foreground mb-1">Sign in</h2>
      <p className="text-sm text-muted-foreground mb-5">Enter your credentials to continue</p>

      {step === "credentials" ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-foreground mb-1.5">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1"
              placeholder="you@company.com"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-foreground mb-1.5">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1"
              placeholder="••••••••"
              required
            />
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleOtp} className="space-y-4">
          <p className="text-sm text-muted-foreground">
            We sent a verification code to <span className="text-foreground font-medium">{email}</span>
          </p>

          <div>
            <label className="block text-xs font-medium text-foreground mb-1.5">Verification code</label>
            <input
              type="text"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1 tracking-widest text-center"
              placeholder="000000"
              maxLength={6}
              autoFocus
              required
            />
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? "Verifying..." : "Verify"}
          </button>

          <button
            type="button"
            onClick={() => { setStep("credentials"); setError(""); setOtp(""); }}
            className="w-full text-xs text-muted-foreground hover:text-foreground"
          >
            ← Back
          </button>
        </form>
      )}

      {step === "credentials" && (
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Don't have an account?{" "}
          <button onClick={() => navigate("/auth/signup")} className="text-accent hover:underline font-medium">
            Sign up
          </button>
        </p>
      )}
    </div>
  );
}
