import {
  BarChart3,
  Bell,
  FileSearch,
  Home,
  ListChecks,
  Lock,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import { DEMO_ROLES, type DemoRoleId } from '../types/bail';

export type ActiveView =
  | 'home'
  | 'analyzer'
  | 'tracker'
  | 'dashboard'
  | 'notifications'
  | 'privacy';

interface SidebarProps {
  activeView: ActiveView;
  onNavigate: (view: ActiveView) => void;
  activeRole: DemoRoleId;
  onRoleChange: (role: DemoRoleId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  counts: {
    total: number;
    delayed: number;
    activeNotifications: number;
  };
}

const NAV_ITEMS: { id: ActiveView; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Overview', icon: Home },
  { id: 'analyzer', label: 'AI Bail Order Analyzer', icon: FileSearch },
  { id: 'tracker', label: 'Post-Bail Release Tracker', icon: ListChecks },
  { id: 'dashboard', label: 'Legal Aid Dashboard', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications & Alerts', icon: Bell },
  { id: 'privacy', label: 'Privacy & Data Security', icon: Lock },
];

export function Sidebar({
  activeView,
  onNavigate,
  activeRole,
  onRoleChange,
  mobileOpen,
  onCloseMobile,
  counts,
}: SidebarProps) {
  const currentRoleObj = DEMO_ROLES.find((r) => r.id === activeRole) ?? DEMO_ROLES[0];

  const content = (
    <div className="flex h-full flex-col bg-[#0B1F3A] text-slate-100">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
        <button
          type="button"
          onClick={() => {
            onNavigate('home');
            onCloseMobile();
          }}
          className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded-md"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600/25 border border-blue-400/30 text-blue-200">
            <Scale className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap">
            FreedomFlow AI
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-5" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-white/15 text-white'
                  : 'text-slate-300 hover:bg-white/8 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'tracker' && (
                <span className="font-mono text-xs tabular-nums text-slate-300">
                  {counts.total}
                </span>
              )}
              {item.id === 'dashboard' && counts.delayed > 0 && (
                <span className="font-mono text-xs tabular-nums text-amber-300">
                  {counts.delayed} delayed
                </span>
              )}
              {item.id === 'notifications' && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    counts.activeNotifications > 0 ? 'text-amber-300' : 'text-slate-400'
                  }`}
                >
                  {counts.activeNotifications}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-white/10 px-4 py-4 space-y-3">
        <div>
          <label
            htmlFor="demo-role-select"
            className="flex items-center gap-2 text-xs font-medium text-slate-300 mb-1.5"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-blue-300 shrink-0" aria-hidden="true" />
            <span>Authorised Demo Role</span>
          </label>
          <select
            id="demo-role-select"
            value={activeRole}
            onChange={(e) => onRoleChange(e.target.value as DemoRoleId)}
            className="w-full rounded-lg border border-white/15 bg-[#112B4F] px-3 py-2 text-xs font-medium text-white focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-400/40"
          >
            {DEMO_ROLES.map((role) => (
              <option key={role.id} value={role.id} className="bg-[#0B1F3A] text-white">
                {role.label}
              </option>
            ))}
          </select>
          <p className="mt-2 text-xs leading-relaxed text-slate-300/90">
            {currentRoleObj.description}
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#08172C] p-3 text-[11px] leading-relaxed text-slate-300">
          Prototype using fictional data only. Not connected to actual courts, police stations, or
          prisons. Not a substitute for legal advice or official judicial records.
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:block lg:w-[268px] lg:shrink-0 border-r border-slate-200">
        <div className="sticky top-0 h-screen">{content}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full shadow-xl">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
