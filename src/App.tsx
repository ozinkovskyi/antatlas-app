import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { SignedIn, SignedOut, RedirectToSignIn, useAuth } from "@clerk/clerk-react";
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
import ReviewQueuePage from "@/pages/ReviewQueuePage";
import SettingsPage from "@/pages/SettingsPage";
import { ArchitecturePage, FeatureTrailsPage } from "@/pages/PlaceholderPages";
import NotFound from "@/pages/NotFound";

const queryClient = new QueryClient();

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isLoaded } = useAuth();
  if (!isLoaded) return null;
  return (
    <>
      <SignedIn>{children}</SignedIn>
      <SignedOut>
        <RedirectToSignIn />
      </SignedOut>
    </>
  );
}

function RootRedirect() {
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
            <Route
              path="review"
              element={
                <ErrorBoundary surface="Review queue">
                  <ReviewQueuePage />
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
