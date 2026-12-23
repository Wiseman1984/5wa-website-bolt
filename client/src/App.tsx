import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { lazy, Suspense, useEffect, useState } from "react";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { LanguageProvider } from "./contexts/LanguageContext";
import { WalletContextProvider } from "./lib/walletProvider";

const Home = lazy(() => import("./pages/Home"));
const DefenseHub = lazy(() => import("./pages/DefenseHub"));
const Roadmap = lazy(() => import("./pages/Roadmap"));

function MuseumRedirect() {
  useEffect(() => {
    window.location.replace("/#threat-map");
  }, []);
  return null;
}

function Router() {
  const [location] = useLocation();
  const [homeVisited, setHomeVisited] = useState(location === "/");
  const isHome = location === "/";

  useEffect(() => {
    if (isHome) setHomeVisited(true);
  }, [isHome]);

  return (
    <Suspense fallback={null}>
      {homeVisited && (
        <div
          className={isHome ? "block" : "pointer-events-none invisible absolute left-0 top-0 z-0 h-0 w-full overflow-hidden"}
          aria-hidden={!isHome}
        >
          <Home />
        </div>
      )}
      {!isHome && (
        <Switch>
          <Route path="/museum" component={MuseumRedirect} />
          <Route path="/defense-hub" component={DefenseHub} />
          <Route path="/roadmap" component={Roadmap} />
          <Route path="/404" component={NotFound} />
          <Route component={NotFound} />
        </Switch>
      )}
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <LanguageProvider>
          <WalletContextProvider>
            <TooltipProvider>
              <Toaster />
              <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]">
                <Router />
              </div>
            </TooltipProvider>
          </WalletContextProvider>
        </LanguageProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
