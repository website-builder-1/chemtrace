import { lazy, Suspense, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
const Index = lazy(() => import("./pages/Index.tsx"));
const Auth = lazy(() => import("./pages/Auth.tsx"));
import Landing from "./pages/Landing.tsx";
const Team = lazy(() => import("./pages/Team.tsx"));
const Terms = lazy(() => import("./pages/Terms.tsx"));
const Privacy = lazy(() => import("./pages/Privacy.tsx"));
const RequestAccess = lazy(() => import("./pages/RequestAccess.tsx"));
const Research = lazy(() => import("./pages/Research.tsx"));
const Benchmark = lazy(() => import("./pages/Benchmark.tsx"));
const Admin = lazy(() => import("./pages/Admin.tsx"));
const Moderator = lazy(() => import("./pages/Moderator.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));
const Welcome = lazy(() => import("./pages/Welcome.tsx"));
import RequireAuth from "./components/site/RequireAuth";
import { PageMeta } from "./components/site/PageMeta";
import { CookieConsent } from "./components/site/CookieConsent";
import { PRIVATE_ROUTES } from "./content/routes";

const PRIVATE_DESCRIPTION = "Private Chemtraceit client area. Sign in with the account provided by your Chemtraceit contact.";
const SITE_TITLE = "Chemtraceit — Synthesis route planning, sourcing & risk";

// Sign-in, tool and staff pages are always noindex. Staff routes use the normal site title
// until their page confirms the visitor's role. Titles come from PRIVATE_ROUTES.
export const Private = ({ path, title = PRIVATE_ROUTES.find((route) => route.path === path)?.title }: { title?: string; path: string }) => (
  <PageMeta noindex title={title ? `${title} — Chemtraceit` : SITE_TITLE} description={PRIVATE_DESCRIPTION} path={path} />
);

const PageFallback = () => <div className="min-h-screen bg-background" aria-busy="true" />;

const queryClient = new QueryClient();

/** Providers every page needs; the router is supplied by the caller (browser, or the build-time page renderer). */
export const AppProviders = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      {children}
    </TooltipProvider>
  </QueryClientProvider>
);

/** Everything inside the router. */
export const AppContent = () => (
  <>
        <CookieConsent />
        <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/app" element={<><Private path="/app" /><RequireAuth><Index /></RequireAuth></>} />
          <Route path="/team" element={<Team />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/request-access" element={<RequestAccess />} />
          <Route path="/research" element={<><Private path="/research" /><RequireAuth><Research /></RequireAuth></>} />
          <Route path="/welcome" element={<><Private path="/welcome" /><Welcome /></>} />
          <Route path="/benchmark" element={<><Private path="/benchmark" /><Benchmark /></>} />
          <Route path="/admin" element={<><Private path="/admin" /><Admin /></>} />
          <Route path="/admin/benchmark" element={<><Private path="/admin/benchmark" /><Benchmark /></>} />
          <Route path="/moderator" element={<><Private path="/moderator" /><Moderator /></>} />
          <Route path="/auth" element={<><Private path="/auth" /><Auth /></>} />
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<><Private title="Page not found" path="/404" /><NotFound /></>} />
        </Routes>
        </Suspense>
  </>
);

const App = () => (
  <AppProviders>
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  </AppProviders>
);

export default App;
