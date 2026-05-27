import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { isDemoMode } from "@/lib/demoMode";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import AuthLayout from "@/layouts/AuthLayout";
import OnboardingLayout from "@/layouts/OnboardingLayout";
import DashboardLayout from "@/layouts/DashboardLayout";
import LoginPage from "@/pages/LoginPage";
import SignupPage from "@/pages/SignupPage";
import OnboardingPage from "@/pages/OnboardingPage";
import GitHubCallbackPage from "@/pages/GitHubCallbackPage";
import FreshnessPage from "@/pages/FreshnessPage";
import UndocumentedPage from "@/pages/UndocumentedPage";
import ReviewQueuePage from "@/pages/ReviewQueuePage";
import MyQueuePage from "@/pages/MyQueuePage";
import RepoDiagnosticsPage from "@/pages/RepoDiagnosticsPage";
import SettingsPage from "@/pages/SettingsPage";
import { ArchitecturePage, FeatureTrailsPage } from "@/pages/PlaceholderPages";
import LimitationsPage from "@/pages/LimitationsPage";
import NotFound from "@/pages/NotFound";

const queryClient = new QueryClient();

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  // Match the local RootRedirect pattern: signed-out users land on the
  // app's own /auth/login page rather than Clerk's hosted sign-in.
  // Demo session bypass happens before the Clerk check so the demo flow works
  // even with no Clerk publishable key configured.
  if (isDemoMode()) return <>{children}</>;
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return null;
  if (!isSignedIn) return <Navigate to="/auth/login" replace />;
  return <>{children}</>;
}

function RootRedirect() {
  if (isDemoMode()) return <Navigate to="/dashboard" replace />;
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return null;
  return <Navigate to={isSignedIn ? "/dashboard" : "/auth/login"} replace />;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Sonner />
      <BrowserRouter>
        <Routes>
          {/* Root redirect */}
          <Route path="/" element={<RootRedirect />} />

          {/* Auth */}
          <Route path="/auth" element={<AuthLayout />}>
            <Route path="login" element={<LoginPage />} />
            <Route path="signup" element={<SignupPage />} />
          </Route>

          {/* GitHub App install callback */}
          <Route
            path="/github/callback"
            element={
              <ProtectedRoute>
                <GitHubCallbackPage />
              </ProtectedRoute>
            }
          />

          {/* Onboarding */}
          <Route
            path="/onboarding"
            element={
              <ProtectedRoute>
                <OnboardingLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<OnboardingPage />} />
          </Route>

          {/* Dashboard */}
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route
              index
              element={
                <ErrorBoundary surface="Freshness page">
                  <FreshnessPage />
                </ErrorBoundary>
              }
            />
            {/* Canonical route + legacy alias. The page now hosts multiple
                kinds (repo, space, …); "Coverage gaps" is the broader name.
                The /undocumented URL stays alive as a redirect so any
                existing bookmarks or shared links still resolve. */}
            <Route
              path="coverage-gaps"
              element={
                <ErrorBoundary surface="Coverage gaps">
                  <UndocumentedPage />
                </ErrorBoundary>
              }
            />
            <Route
              path="undocumented"
              element={<Navigate to="/dashboard/coverage-gaps" replace />}
            />
            <Route
              path="review"
              element={
                <ErrorBoundary surface="Review queue">
                  <ReviewQueuePage />
                </ErrorBoundary>
              }
            />
            <Route
              path="queue"
              element={
                <ErrorBoundary surface="My queue">
                  <MyQueuePage />
                </ErrorBoundary>
              }
            />
            <Route
              path="repos/:id"
              element={
                <ErrorBoundary surface="Repo diagnostics">
                  <RepoDiagnosticsPage />
                </ErrorBoundary>
              }
            />
            <Route
              path="architecture"
              element={
                <ErrorBoundary surface="Architecture">
                  <ArchitecturePage />
                </ErrorBoundary>
              }
            />
            <Route
              path="trails"
              element={
                <ErrorBoundary surface="Feature trails">
                  <FeatureTrailsPage />
                </ErrorBoundary>
              }
            />
            <Route
              path="limitations"
              element={
                <ErrorBoundary surface="Limitations">
                  <LimitationsPage />
                </ErrorBoundary>
              }
            />
            <Route
              path="settings"
              element={
                <ErrorBoundary surface="Settings">
                  <SettingsPage />
                </ErrorBoundary>
              }
            />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
