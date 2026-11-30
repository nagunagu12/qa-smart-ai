import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  ArrowRight,
  AudioLines,
  Bug,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  FileBarChart,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
  TestTube2,
  UsersRound,
  Building2,
  WandSparkles,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch, apiBaseUrl, responseError } from './lib/api';
import { formatWorkspaceDate } from './lib/date-format';
import { useEscapeKey } from './lib/use-escape-key';
import GeneratorPage from './features/ai-test-case-generator/GeneratorPage';
import BugReportPage from './features/ai-bug-report-generator/BugReportPage';
import TestCasesPage from './features/test-cases/TestCasesPage';
import TestExecutionPage from './features/test-execution/TestExecutionPage';
import BugTrackerPage from './features/bug-tracker/BugTrackerPage';
import VoiceAnalyzerPage from './features/voice-agent-analyzer/VoiceAnalyzerPage';
import ReportsPage from './features/reports/ReportsPage';
import SettingsPage from './features/settings/SettingsPage';
import { AuthProvider, useAuth } from './features/auth/auth-context';
import { ChangePasswordPage, LoginPage, SessionLoading } from './features/auth/AuthPages';
import UsersPage from './features/auth/UsersPage';
import WorkspacesPage from './features/auth/WorkspacesPage';
import { SettingsProvider, useSettings } from './features/settings/settings-context';
import type { ThemePreference } from './features/settings/settings-context';
import type {
  DashboardActivity,
  DailyExecutionPoint,
  ReportFilters,
  ReportOverview,
} from './features/reports/types';
import type { ExecutionRecord } from './features/test-execution/types';
import type { BugDraft } from './features/bug-tracker/types';

type HealthStatus = 'checking' | 'connected' | 'unavailable';
type NavigationItem = {
  label: string;
  icon: LucideIcon;
  description: string;
};

const navigation: NavigationItem[] = [
  { label: 'Dashboard', icon: LayoutDashboard, description: 'Your QA activity at a glance.' },
  { label: 'AI Test Case Generator', icon: WandSparkles, description: 'Create editable test-case drafts from a feature description.' },
  { label: 'AI Bug Report Generator', icon: Bug, description: 'Create editable bug-report drafts from issue details and evidence.' },
  { label: 'Test Cases', icon: TestTube2, description: 'Create, organize, and review reusable test cases.' },
  { label: 'Test Execution', icon: CheckCircle2, description: 'Record test runs and review pass, fail, and blocked outcomes.' },
  { label: 'Bug Tracker', icon: ShieldAlert, description: 'Track defects, severity, and resolution status.' },
  { label: 'Voice Agent Analyzer', icon: AudioLines, description: 'Analyze pasted voice-agent transcripts. Audio upload is not included.' },
  { label: 'Reports', icon: FileBarChart, description: 'Review QA summaries and export reports.' },
  { label: 'Settings', icon: Settings, description: 'Manage application preferences.' },
  { label: 'Workspaces', icon: Building2, description: 'Workspaces and their members (Admins and Managers).' },
  { label: 'Users', icon: UsersRound, description: 'Manage team accounts (Admin only).' },
];

// Pages that only create drafts, so they are hidden from read-only Viewers.
const WRITE_ONLY_PAGES = new Set(['AI Test Case Generator', 'AI Bug Report Generator']);

/** Which pages the signed-in user may open (the server enforces the same rules). */
function pageVisible(label: string, access: { isAdmin: boolean; canWrite: boolean; managesAnyWorkspace: boolean }) {
  if (label === 'Users') return access.isAdmin;
  if (label === 'Workspaces') return access.isAdmin || access.managesAnyWorkspace;
  return access.canWrite || !WRITE_ONLY_PAGES.has(label);
}

function getInitialTheme(): ThemePreference {
  const savedTheme = window.localStorage.getItem('qa-smart-ai-theme');
  if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') return savedTheme;
  return 'system';
}

function HealthIndicator({ status }: { status: HealthStatus }) {
  const label = {
    checking: 'Checking API',
    connected: 'API connected',
    unavailable: 'API unavailable',
  }[status];

  return (
    <div
      className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:flex"
      role="status"
      title={status === 'unavailable' ? 'Start the FastAPI server to connect.' : undefined}
    >
      <span
        className={`h-2 w-2 rounded-full ${status === 'connected' ? 'bg-emerald-500' : status === 'unavailable' ? 'bg-rose-500' : 'animate-pulse bg-amber-400'}`}
        aria-hidden="true"
      />
      {label}
    </div>
  );
}

function Sidebar({
  activePage,
  workspaceName,
  collapsed,
  mobileOpen,
  onNavigate,
  onToggleCollapsed,
  onCloseMobile,
}: {
  activePage: string;
  workspaceName: string;
  collapsed: boolean;
  mobileOpen: boolean;
  onNavigate: (label: string) => void;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
}) {
  useEscapeKey(onCloseMobile, mobileOpen);
  const { isAdmin, canWrite, workspaces } = useAuth();
  const managesAnyWorkspace = workspaces.some((w) => w.role === 'Manager');
  const visibleNavigation = navigation.filter((item) => pageVisible(item.label, { isAdmin, canWrite, managesAnyWorkspace }));
  return (
    <>
      {mobileOpen && (
        <button
          aria-label="Close navigation menu"
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
          onClick={onCloseMobile}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-200 bg-white transition-[width,transform] duration-200 dark:border-slate-800 dark:bg-slate-950 lg:translate-x-0 print:hidden ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'lg:w-[84px]' : 'lg:w-64'}`}
      >
        <div className={`flex h-[76px] items-center border-b border-slate-100 px-5 dark:border-slate-800 ${collapsed ? 'lg:justify-center lg:px-3' : 'justify-between'}`}>
          <button
            className="flex items-center gap-3 rounded-xl text-left"
            onClick={() => onNavigate('Dashboard')}
            aria-label={collapsed ? 'QA Smart AI: go to Dashboard' : undefined}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-lg shadow-indigo-200 dark:shadow-none">
              <FlaskConical size={21} strokeWidth={2.2} />
            </span>
            <span className={`whitespace-nowrap ${collapsed ? 'lg:hidden' : ''}`}>
              <span className="block text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
                QA Smart <span className="text-indigo-600 dark:text-indigo-400">AI</span>
              </span>
              <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                {workspaceName}
              </span>
              <span className="sr-only">, go to Dashboard</span>
            </span>
          </button>
          <button
            aria-label="Close navigation menu"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
            onClick={onCloseMobile}
          >
            <X size={18} />
          </button>
        </div>

        <div className={`px-4 pb-3 pt-6 ${collapsed ? 'lg:px-3' : ''}`}>
          <div className={`mb-3 flex items-center justify-between px-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400 ${collapsed ? 'lg:justify-center' : ''}`}>
            <span className={collapsed ? 'lg:hidden' : ''}>Workspace</span>
            <button
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden rounded-md p-1 text-slate-500 dark:text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 lg:block"
              onClick={onToggleCollapsed}
            >
              {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>
          <nav aria-label="Primary navigation" className="space-y-1">
            {visibleNavigation.map(({ label, icon: Icon }) => {
              const isActive = activePage === label;
              return (
                <button
                  key={label}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={collapsed ? label : undefined}
                  className={`group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-medium transition ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-white'
                  } ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}
                  onClick={() => {
                    onNavigate(label);
                    onCloseMobile();
                  }}
                  title={collapsed ? label : undefined}
                >
                  <Icon
                    className={`shrink-0 ${isActive ? 'text-indigo-600 dark:text-indigo-300' : 'text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200'}`}
                    size={18}
                    strokeWidth={1.9}
                  />
                  <span className={`whitespace-nowrap ${collapsed ? 'lg:hidden' : ''}`}>{label}</span>
                  {label === 'AI Test Case Generator' && (
                    <span aria-hidden="true" className={`ml-auto rounded-md bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300 ${collapsed ? 'lg:hidden' : ''}`}>
                      AI
                    </span>
                  )}
                  {label === 'Dashboard' && isActive && (
                    <span className={`ml-auto h-1.5 w-1.5 rounded-full bg-indigo-500 ${collapsed ? 'lg:hidden' : ''}`} />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className={`mt-auto border-t border-slate-100 p-4 dark:border-slate-800 ${collapsed ? 'lg:px-3' : ''}`}>
          <div className={`rounded-2xl bg-slate-50 p-3 dark:bg-slate-900 ${collapsed ? 'lg:flex lg:justify-center lg:bg-transparent lg:p-0' : ''}`}>
            <div className={`mb-2 flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 ${collapsed ? 'lg:hidden' : ''}`}>
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300">
                <Sparkles size={13} />
              </span>
              {workspaceName}
            </div>
            <p className={`text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 ${collapsed ? 'lg:hidden' : ''}`}>
              Local reports use records saved in the configured database.
            </p>
            <button
              className="hidden rounded-lg p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:block"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={onToggleCollapsed}
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
          </div>
          <div className={`mt-3 flex items-center gap-2 px-2 py-2 text-xs text-slate-500 dark:text-slate-400 ${collapsed ? 'lg:justify-center' : ''}`}>
            <CircleHelp size={15} />
            <span className={collapsed ? 'lg:hidden' : ''}>Help & support</span>
          </div>
        </div>
      </aside>
    </>
  );
}

function TopBar({
  activePage,
  workspaceName,
  healthStatus,
  isDark,
  onToggleTheme,
  onOpenMobile,
  onChangePassword,
}: {
  activePage: string;
  workspaceName: string;
  healthStatus: HealthStatus;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenMobile: () => void;
  onChangePassword: () => void;
}) {
  const { snapshot } = useSettings();
  const today = formatWorkspaceDate(new Date().toISOString(), snapshot.settings);

  return (
    <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/90 sm:px-7 lg:px-9 print:hidden">
      <div className="flex min-w-0 items-center gap-3">
        <button
          aria-label="Open navigation menu"
          className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
          onClick={onOpenMobile}
        >
          <Menu size={19} />
        </button>
        <div className="min-w-0">
          <div className="hidden items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 sm:flex">
            <span>{workspaceName}</span>
            <ChevronRight size={13} />
            <span className="truncate text-slate-500 dark:text-slate-400">{activePage}</span>
          </div>
          <h1 className="truncate text-[15px] font-semibold text-slate-900 dark:text-white sm:mt-1 sm:text-base">
            {activePage}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <span className="hidden text-xs text-slate-500 dark:text-slate-400 xl:block">{today}</span>
        <WorkspaceSwitcher />
        <HealthIndicator status={healthStatus} />
        <span className="hidden h-7 w-px bg-slate-200 dark:bg-slate-800 sm:block" />
        <button
          aria-label={`Switch to ${isDark ? 'light' : 'dark'} mode`}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-indigo-200 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-indigo-300"
          onClick={onToggleTheme}
        >
          {isDark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <AccountMenu onChangePassword={onChangePassword} />
      </div>
    </header>
  );
}

function WorkspaceSwitcher() {
  const { workspace, workspaces, selectWorkspace } = useAuth();
  const [error, setError] = useState('');
  const options = workspaces.filter((w) => !w.is_archived);
  if (!workspace || options.length < 2) return null;
  return (
    <label className="hidden items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 md:flex" title={error || undefined}>
      <Building2 aria-hidden="true" size={15} />
      <span className="sr-only">Workspace</span>
      <select
        aria-label="Workspace"
        className="max-w-[200px] truncate rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        onChange={(event) => {
          setError('');
          selectWorkspace(Number(event.target.value)).catch((switchError) => setError(switchError instanceof Error ? switchError.message : 'Could not switch workspace.'));
        }}
        value={workspace.id}
      >
        {options.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
    </label>
  );
}

function AccountMenu({ onChangePassword }: { onChangePassword: () => void }) {
  const { user, signOut, workspace, workspaceRole } = useAuth();
  const [open, setOpen] = useState(false);
  useEscapeKey(() => setOpen(false), open);
  const initials = (user?.display_name || user?.email || 'QA')
    .split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'QA';
  return (
    <div className="relative">
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        // Starts with the visible initials so the accessible name contains the visible label (WCAG 2.5.3).
        aria-label={`${initials} - Account: ${user?.display_name ?? ''} (${user?.role ?? ''})`}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white ring-2 ring-indigo-100 dark:ring-slate-800"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        {initials}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900" role="menu">
          <div className="px-3 py-2">
            <p className="truncate font-semibold text-slate-900 dark:text-white">{user?.display_name}</p>
            <p className="truncate text-xs text-slate-600 dark:text-slate-400">{user?.email}</p>
            <span className="mt-1.5 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-300">{workspaceRole ? `${workspaceRole} · ${workspace?.name ?? ''}` : user?.role}</span>
            {user?.role === 'Admin' && <span className="ml-1 mt-1.5 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-400/10 dark:text-amber-200">Admin</span>}
          </div>
          <button className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800" onClick={() => { setOpen(false); onChangePassword(); }} role="menuitem" type="button">
            <KeyRound size={15} /> Change password
          </button>
          <button className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800" onClick={() => void signOut()} role="menuitem" type="button">
            <LogOut size={15} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function StatCard({
  title,
  value,
  description,
  icon: Icon,
  tone,
  onClick,
}: {
  title: string;
  value: string;
  description: string;
  icon: LucideIcon;
  tone: 'indigo' | 'emerald' | 'rose' | 'amber';
  onClick: () => void;
}) {
  const toneStyles = {
    indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-400/10 dark:text-indigo-300',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-300',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-400/10 dark:text-rose-300',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-400/10 dark:text-amber-300',
  }[tone];
  return (
    <button
      className="w-full rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_2px_8px_rgba(15,23,42,0.025)] transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
      onClick={onClick}
      type="button"
    >
      <div className="flex items-start justify-between gap-3">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${toneStyles}`}>
          <Icon size={19} strokeWidth={1.9} />
        </div>
        <ArrowRight className="text-slate-300" size={15} />
      </div>
      <div className="mt-5">
        <p className="text-[12px] font-medium text-slate-500 dark:text-slate-400">{title}</p>
        <p className="mt-1.5 text-[27px] font-bold tracking-tight text-slate-900 dark:text-white">{value}</p>
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-500">{description}</p>
      </div>
    </button>
  );
}

function ExecutionChart({
  items,
  loading,
  onNavigate,
}: {
  items: DailyExecutionPoint[];
  loading: boolean;
  onNavigate: (label: string) => void;
}) {
  const { snapshot } = useSettings();
  const formatDay = (value: unknown) => formatWorkspaceDate(String(value), snapshot.settings);
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_8px_rgba(15,23,42,0.025)] dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Test executions</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Daily results from saved execution history</p>
        </div>
        <button
          className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-300"
          onClick={() => onNavigate('Reports')}
          type="button"
        >
          View reports
        </button>
      </div>
      <div
        className="mt-5 h-[245px] w-full"
        role="img"
        aria-label="Test executions over time, showing passed and failed tests"
      >
        {loading ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-500" role="status">Loading execution chart…</div>
        ) : items.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
            No executions recorded yet.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={items} margin={{ top: 8, right: 6, left: -22, bottom: 0 }} barGap={5}>
              <CartesianGrid vertical={false} stroke="#eef0f5" strokeDasharray="4 5" />
              <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} dy={9} tickFormatter={formatDay} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} dx={-3} allowDecimals={false} />
              <Tooltip labelFormatter={formatDay} />
              <Bar dataKey="passed" name="Passed" fill="#6574e8" radius={[4, 4, 0, 0]} maxBarSize={24} />
              <Bar dataKey="failed" name="Failed" fill="#f1a0a5" radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="mt-2 flex items-center gap-5 border-t border-slate-100 pt-4 dark:border-slate-800">
        <span className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="h-2 w-2 rounded-sm bg-indigo-500" /> Passed
        </span>
        <span className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="h-2 w-2 rounded-sm bg-rose-300" /> Failed
        </span>
        <span className="ml-auto text-[10px] text-slate-500 dark:text-slate-400">Saved execution records</span>
      </div>
    </section>
  );
}

function ActivityFeed({
  items,
  loading,
  onNavigate,
}: {
  items: DashboardActivity[];
  loading: boolean;
  onNavigate: (label: string) => void;
}) {
  const { snapshot } = useSettings();
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_8px_rgba(15,23,42,0.025)] dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent activity</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">A snapshot of recent QA work</p>
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
          Database-backed
        </span>
      </div>
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500" role="status">Loading activity…</p>
      ) : items.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">No QA activity has been recorded yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) => {
            const Icon = item.record_type === 'execution'
              ? CheckCircle2
              : item.record_type === 'bug'
                ? Bug
                : AudioLines;
            return (
              <li key={item.id} className="flex items-start gap-3 py-3.5 first:pt-1 last:pb-1">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-400/10 dark:text-indigo-300">
                  <Icon size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">{item.title}</p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{item.detail}</p>
                </div>
                <time className="shrink-0 pt-0.5 text-[10px] text-slate-500 dark:text-slate-400" dateTime={item.occurred_at}>
                  {formatWorkspaceDate(item.occurred_at, snapshot.settings)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
      <button
        className="mt-3 flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-300"
        onClick={() => onNavigate('Reports')}
        type="button"
      >
        View reports <ArrowRight size={14} />
      </button>
    </section>
  );
}

function Dashboard({
  onNavigate,
  onOpenReports,
}: {
  onNavigate: (label: string) => void;
  onOpenReports: (filters: ReportFilters) => void;
}) {
  const { snapshot } = useSettings();
  const { canWrite } = useAuth();
  const [report, setReport] = useState<ReportOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadSummary() {
      setLoading(true);
      setError('');
      try {
        const response = await apiFetch(`${apiBaseUrl}/api/v1/reports/summary`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(await responseError(response));
        setReport(await response.json());
      } catch (requestError) {
        if (controller.signal.aborted) return;
        setError(requestError instanceof Error ? requestError.message : 'Unable to load dashboard metrics.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadSummary();
    return () => controller.abort();
  }, [retry]);

  const metrics = report?.summary;
  const display = (value: number | undefined) => (
    loading ? '—' : error ? 'Unavailable' : (value ?? 0).toLocaleString()
  );
  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-10 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="flex items-center gap-1 rounded-full border border-indigo-100 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700 dark:border-indigo-400/20 dark:bg-indigo-400/10 dark:text-indigo-300">
              <Sparkles size={11} /> {snapshot.settings.workspace_name}
            </span>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300">
              Saved records
            </span>
          </div>
          <h2 className="text-[23px] font-bold tracking-tight text-slate-900 dark:text-white sm:text-[27px]">
            Quality overview
          </h2>
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:text-[13px]">
            A quick look at your testing progress, recent activity, and release health.
          </p>
        </div>
        {canWrite && (
          <button
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-200 transition hover:bg-indigo-700 dark:shadow-none"
            onClick={() => onNavigate('Test Cases')}
          >
            <Plus size={15} /> New test case
          </button>
        )}
      </div>

      {error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200" role="alert">
          <span>{error}</span>
          <button className="font-semibold" onClick={() => setRetry((current) => current + 1)} type="button">Retry</button>
        </div>
      )}

      <div className="mb-5 grid grid-cols-1 gap-4 min-[440px]:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total test cases"
          value={display(metrics?.total_test_cases)}
          description="Active saved cases"
          icon={FlaskConical}
          tone="indigo"
          onClick={() => onOpenReports({})}
        />
        <StatCard
          title="Passed tests"
          value={display(metrics?.passed_tests)}
          description="Latest recorded status"
          icon={CheckCircle2}
          tone="emerald"
          onClick={() => onOpenReports({ test_status: 'Pass' })}
        />
        <StatCard
          title="Failed tests"
          value={display(metrics?.failed_tests)}
          description="Latest recorded status · view failed cases"
          icon={ShieldAlert}
          tone="rose"
          onClick={() => onOpenReports({ test_status: 'Fail' })}
        />
        <StatCard
          title="Open bugs"
          value={display(metrics?.open_bugs)}
          description="Open and reopened defects"
          icon={Bug}
          tone="amber"
          onClick={() => onOpenReports({ bug_status: 'open' })}
        />
      </div>

      <div className="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(330px,1fr)]">
        <ExecutionChart
          items={report?.daily_execution_trend ?? []}
          loading={loading}
          onNavigate={onNavigate}
        />
        <ActivityFeed
          items={report?.recent_activity ?? []}
          loading={loading}
          onNavigate={onNavigate}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-400/10 dark:text-violet-300">
              <WandSparkles size={19} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">AI test assistance</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Draft test ideas from a feature description.</p>
            </div>
          </div>
          {canWrite && (
            <button
              aria-label="Open AI test case generator"
              className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-indigo-200 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300"
              onClick={() => onNavigate('AI Test Case Generator')}
            >
              <ArrowRight size={16} />
            </button>
          )}
        </section>
        <section className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-400/10 dark:text-sky-300">
              <Activity size={19} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Test coverage</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Active cases with a matching recorded execution</p>
            </div>
          </div>
          <span className="text-xl font-bold text-slate-800 dark:text-slate-100">
            {loading ? '—' : error ? 'Unavailable' : `${(metrics?.execution_coverage ?? 0).toFixed(1)}%`}
          </span>
        </section>
      </div>

    </div>
  );
}

function PlaceholderPage({ label, onBack }: { label: string; onBack: () => void }) {
  const item = navigation.find(({ label: itemLabel }) => itemLabel === label);
  const Icon = item?.icon ?? Settings;

  return (
    <div className="mx-auto flex min-h-[calc(100vh-116px)] max-w-[900px] flex-col items-center justify-center px-6 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-400/10 dark:text-indigo-300">
        <Icon size={25} />
      </span>
      <span className="mt-5 rounded-full border border-indigo-100 bg-indigo-50 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.13em] text-indigo-700 dark:border-indigo-400/20 dark:bg-indigo-400/10 dark:text-indigo-300">
        Coming in a future sprint
      </span>
      <h2 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{label}</h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
        {item?.description ?? 'Workspace preferences will be available here.'}
      </p>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        This page is a placeholder. It does not create, change, or save QA records yet.
      </p>
      <button
        className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
        onClick={onBack}
      >
        <LayoutDashboard size={15} /> Back to dashboard
      </button>
    </div>
  );
}

function WorkspaceApp() {
  const [activePage, setActivePage] = useState('Dashboard');
  const [reportFilters, setReportFilters] = useState<ReportFilters>({});
  const [bugPrefill, setBugPrefill] = useState<ExecutionRecord | null>(null);
  const [voiceBugPrefill, setVoiceBugPrefill] = useState<BugDraft | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>(getInitialTheme);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  );
  const [healthStatus, setHealthStatus] = useState<HealthStatus>('checking');
  const [changingPassword, setChangingPassword] = useState(false);
  const { snapshot } = useSettings();
  const { isAdmin, canWrite, workspaces } = useAuth();
  const isDark = theme === 'dark' || (theme === 'system' && systemDark);

  const openFilteredReport = (filters: ReportFilters) => {
    setReportFilters(filters);
    setActivePage('Reports');
  };

  useEffect(() => {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    window.localStorage.setItem('qa-smart-ai-theme', theme);
  }, [theme, isDark]);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mediaQuery) return undefined;
    const updateSystemTheme = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(mediaQuery.matches);
    mediaQuery.addEventListener('change', updateSystemTheme);
    return () => mediaQuery.removeEventListener('change', updateSystemTheme);
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function checkApiHealth() {
      try {
        const response = await apiFetch(`${apiBaseUrl}/health`, {
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) {
          throw new Error(`Health check failed with HTTP ${response.status}.`);
        }
        const result: unknown = await response.json();
        if (
          typeof result !== 'object'
          || result === null
          || !('status' in result)
          || result.status !== 'healthy'
        ) {
          throw new Error('The API returned an unexpected health response.');
        }
        if (isMounted) setHealthStatus('connected');
      } catch {
        if (isMounted) setHealthStatus('unavailable');
      }
    }

    void checkApiHealth();
    return () => {
      isMounted = false;
    };
  }, []);

  if (changingPassword) return <ChangePasswordPage onCancel={() => setChangingPassword(false)} />;
  const pageAllowed = pageVisible(activePage, { isAdmin, canWrite, managesAnyWorkspace: workspaces.some((w) => w.role === 'Manager') });

  return (
    <div className="min-h-screen bg-[#f7f8fc] text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        activePage={activePage}
        workspaceName={snapshot.settings.workspace_name}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onNavigate={setActivePage}
        onToggleCollapsed={() => setCollapsed((value) => !value)}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className={`min-h-screen transition-[margin] duration-200 ${collapsed ? 'lg:ml-[84px]' : 'lg:ml-64'} print:ml-0 print:min-h-0`}>
        <TopBar
          activePage={activePage}
          workspaceName={snapshot.settings.workspace_name}
          healthStatus={healthStatus}
          isDark={isDark}
          onToggleTheme={() => setTheme(isDark ? 'light' : 'dark')}
          onOpenMobile={() => setMobileOpen(true)}
          onChangePassword={() => setChangingPassword(true)}
        />
        <main>
          {!pageAllowed ? (
            <PlaceholderPage label="This page is not available for your role" onBack={() => setActivePage('Dashboard')} />
          ) : activePage === 'Dashboard' ? (
            <Dashboard onNavigate={setActivePage} onOpenReports={openFilteredReport} />
          ) : activePage === 'AI Test Case Generator' ? (
            <GeneratorPage />
          ) : activePage === 'AI Bug Report Generator' ? (
            <BugReportPage />
          ) : activePage === 'Test Cases' ? (
            <TestCasesPage />
          ) : activePage === 'Test Execution' ? (
            <TestExecutionPage onCreateBug={(execution) => {
              setBugPrefill(execution);
              setActivePage('Bug Tracker');
            }} />
          ) : activePage === 'Voice Agent Analyzer' ? (
            <VoiceAnalyzerPage onCreateBugDraft={(draft) => {
              setVoiceBugPrefill(draft);
              setActivePage('Bug Tracker');
            }} />
          ) : activePage === 'Bug Tracker' ? (
            <BugTrackerPage
              prefillExecution={bugPrefill}
              onPrefillConsumed={() => setBugPrefill(null)}
              prefillDraft={voiceBugPrefill}
              onDraftPrefillConsumed={() => setVoiceBugPrefill(null)}
            />
          ) : activePage === 'Reports' ? (
            <ReportsPage initialFilters={reportFilters} />
          ) : activePage === 'Settings' ? (
            <SettingsPage themePreference={theme} onThemePreferenceChange={setTheme} />
          ) : activePage === 'Users' ? (
            <UsersPage />
          ) : activePage === 'Workspaces' ? (
            <WorkspacesPage />
          ) : (
            <PlaceholderPage label={activePage} onBack={() => setActivePage('Dashboard')} />
          )}
        </main>
        <footer className="border-t border-slate-200/70 px-4 py-4 text-center text-[10px] text-slate-600 dark:text-slate-400 dark:border-slate-800 sm:px-7 lg:px-9 print:hidden">
          {snapshot.settings.workspace_name} <span className="mx-1.5">·</span> QA Smart AI
        </footer>
      </div>
    </div>
  );
}

function NoWorkspace() {
  const { user, signOut } = useAuth();
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-xl font-bold">No workspace access yet</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Hi {user?.display_name}. Your account is active, but you have not been added to a workspace. Ask an administrator or a workspace Manager to add you.</p>
        <button className="mt-5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800" onClick={() => void signOut()} type="button">Sign out</button>
      </section>
    </main>
  );
}

function AuthGate() {
  const { status, user, workspace } = useAuth();
  if (status === 'loading') return <SessionLoading />;
  if (status === 'signed-out' || !user) return <LoginPage />;
  if (user.must_change_password) return <ChangePasswordPage />;
  if (!workspace) return <NoWorkspace />;
  // Settings and all QA data load only once a session exists. Keyed by workspace so that
  // switching workspaces remounts every page and no data from the previous one remains.
  return (
    <SettingsProvider key={workspace.id}>
      <WorkspaceApp />
    </SettingsProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
