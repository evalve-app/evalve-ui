import { useCallback, useRef, useState } from "react";
import { Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { EyeOff, LogOut } from "lucide-react";
import { getCurrentAccount, UnauthorizedError } from "./api/client";
import { Alert, Avatar, EvalveLogo, Switch } from "./design-system/components";
import { useEmptyPreview } from "./lib/emptyPreview";
import { useDismiss } from "./lib/useDismiss";
import { useSignOut } from "./lib/useSignOut";
import { LoginPage } from "./pages/LoginPage";
import { SignInAgainDialog } from "./pages/SignInAgainDialog";
import { AgentsPage } from "./pages/AgentsPage";
import { EvaluatorsPage } from "./pages/EvaluatorsPage";
import { WorkersPage } from "./pages/WorkersPage";
import { JobsPage } from "./pages/JobsPage";
import { ApproveDevicePage } from "./pages/ApproveDevicePage";
import { SessionPage } from "./pages/SessionPage";
import { SettingsPage } from "./pages/SettingsPage";
import { AgentLayout } from "./pages/agent/AgentLayout";
import { SessionsTab } from "./pages/agent/SessionsTab";
import { InvestigationReviewPage } from "./pages/agent/InvestigationReviewPage";
import { InvestigationsTab } from "./pages/agent/InvestigationsTab";
import { CohortPage } from "./pages/agent/CohortPage";
import { CohortsTab } from "./pages/agent/CohortsTab";
import { ExperimentsTab } from "./pages/agent/ExperimentsTab";
import { ExperimentPage } from "./pages/agent/ExperimentPage";
import { LoopListTab } from "./pages/agent/loop/LoopListTab";
import { NewLoopPage } from "./pages/agent/loop/NewLoopPage";
import { SkillLoopPage } from "./pages/agent/loop/SkillLoopPage";
import { LoopComparePage, SkillLoopComparePage } from "./pages/agent/loop/LoopComparePage";
import { LoopExperimentPage } from "./pages/agent/loop/LoopExperimentPage";
import { LoopPage } from "./pages/agent/loop/LoopPage";

const NAV = [
  { to: "/agents", label: "Agents" },
  { to: "/evaluators", label: "Evaluators" },
  { to: "/workers", label: "Workers" },
  { to: "/jobs", label: "Jobs" },
  { to: "/settings", label: "Settings" },
];

export function App() {
  return (
    <>
      <AppRoutes />
      <SignInAgainDialog />
    </>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<SignedInLayout />}>
        <Route path="/agents" element={<AgentsPage />} />
        <Route path="/agents/:agentId" element={<AgentLayout />}>
          <Route index element={<Navigate to="sessions" replace />} />
          <Route path="sessions" element={<SessionsTab />} />
          <Route path="investigations" element={<InvestigationsTab />} />
          <Route path="investigations/:investigationId/:stage?" element={<InvestigationReviewPage />} />
          <Route path="cohorts" element={<CohortsTab />} />
          <Route path="cohorts/:cohortId" element={<CohortPage />} />
          <Route path="experiments" element={<ExperimentsTab />} />
          <Route path="experiments/:experimentId" element={<ExperimentPage />} />
          <Route path="loop" element={<LoopListTab />} />
          <Route path="loop/new" element={<NewLoopPage />} />
          <Route path="loop/:loopId" element={<LoopPage />} />
          <Route path="loop/:loopId/experiments/:experimentNumber" element={<LoopExperimentPage />} />
          <Route path="loop/:loopId/compare" element={<LoopComparePage />} />
          <Route path="skill-loop/:slug" element={<SkillLoopPage />} />
          <Route path="skill-loop/:slug/compare" element={<SkillLoopComparePage />} />
        </Route>
        <Route path="/sessions/:sessionId" element={<SessionPage />} />
        <Route path="/devices/verify" element={<ApproveDevicePage />} />
        <Route path="/evaluators" element={<EvaluatorsPage />} />
        <Route path="/workers" element={<WorkersPage />} />
        <Route path="/jobs" element={<JobsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/agents" replace />} />
    </Routes>
  );
}

// Every page behind login goes through here: it checks who is signed in
// (GET /accounts/me) and sends anyone who isn't to /login. That is the 401 of
// a page load. A 401 after the account loaded opens the "Sign in again" dialog
// and keeps the page (see src/lib/signInGate.ts).
function SignedInLayout() {
  const location = useLocation();
  const me = useQuery({ queryKey: ["me"], queryFn: getCurrentAccount });

  if (me.isPending) return <div className="page-message">Loading</div>;
  if (me.error instanceof UnauthorizedError) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (me.isError) {
    return (
      <div className="page-message">
        <Alert variant="destructive" title="Could not reach the Kitaru server">
          {me.error.message}
        </Alert>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* One bar: logo, main nav, account. */}
      <header className="topbar">
        <Link to="/agents" className="topbar-home" aria-label="evalve home">
          <EvalveLogo height={20} />
        </Link>
        <nav className="topbar-nav" aria-label="Main">
          {NAV.map((item) => {
            const active = location.pathname === item.to || location.pathname.startsWith(item.to + "/");
            return (
              <Link key={item.to} to={item.to} className="topbar-link" aria-current={active ? "page" : undefined}>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="topbar-right">
          <EmptyPreviewPill />
          <AccountMenu name={me.data.name} />
        </div>
      </header>
      {/* The key starts the page again for a different account (a sign-in in the
          "Sign in again" dialog), so no state of the account before stays. */}
      <main className="app-main" key={me.data.id}>
        <Outlet />
      </main>
    </div>
  );
}

function AccountMenu({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const signOut = useSignOut();

  useDismiss(ref, open, useCallback(() => setOpen(false), []));

  return (
    <div className="account-menu" ref={ref}>
      <button type="button" className="account-trigger" aria-label="Account" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Avatar initials={name.slice(0, 2).toUpperCase()} size="sm" />
      </button>
      {open ? (
        <div className="menu" role="menu">
          <div className="menu-label">Signed in as</div>
          <div className="menu-name">{name}</div>
          <div className="menu-sep" />
          <EmptyPreviewItem />
          <div className="menu-sep" />
          <button type="button" role="menuitem" className="menu-item" onClick={signOut}>
            <LogOut size={16} aria-hidden />
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

// Shown in the top bar while the empty-state preview is on, so it can't be
// left on by accident during a demo.
function EmptyPreviewPill() {
  const { on, setOn } = useEmptyPreview();
  if (!on) return null;
  return (
    <span className="preview-pill" role="status">
      <EyeOff size={14} aria-hidden />
      Previewing empty states
      <button type="button" className="preview-pill-off" onClick={() => setOn(false)}>
        Turn off
      </button>
    </span>
  );
}

function EmptyPreviewItem() {
  const { on, setOn } = useEmptyPreview();
  return (
    <div className="menu-item menu-toggle" onClick={() => setOn(!on)}>
      <span className="menu-toggle-text">
        <span id="empty-preview-label">Preview empty states</span>
        <span className="menu-toggle-help">How lists look with no data</span>
      </span>
      <Switch checked={on} onCheckedChange={setOn} aria-labelledby="empty-preview-label" />
    </div>
  );
}
