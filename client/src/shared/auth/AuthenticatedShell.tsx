import { Link } from '@tanstack/react-router';
import { useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { approvalWorkspaceQueryOptions } from '@/queries/approvals.ts';
import { AppFooter } from '@/shared/AppFooter.tsx';
import { LocalRoleSwitcher } from './LocalRoleSwitcher.tsx';
import {
  canAccessApprovalWorkspace,
  canAccessFacultyWorkspace,
  hasAdminRole,
  hasCaoRole,
} from './roleAccess.ts';
import { useUser } from './UserContext.tsx';

export const AuthenticatedShell = ({ children }: { children: ReactNode }) => {
  const user = useUser();
  const userName = user.isEmulating ? `Emulating (${user.name})` : user.name;
  const location = useRouterState({
    select: (state) => state.location,
  });
  const pathname = location.pathname;
  const isAdmin = hasAdminRole(user.roles);
  const canApproveLeave = canAccessApprovalWorkspace(user.roles);
  const isLocalDevelopment =
    import.meta.env.DEV && import.meta.env.MODE !== 'test';
  const approvalWorkspaceQuery = useQuery({
    ...approvalWorkspaceQueryOptions(),
    enabled: canApproveLeave,
  });
  const pendingApprovalCount =
    approvalWorkspaceQuery.data?.pendingRequests.length ?? 0;
  const calendarLabel = hasCaoRole(user.roles)
    ? 'CAO Calendar'
    : 'Team Calendar';
  const items = [
    ...(canAccessFacultyWorkspace(user.roles)
      ? [
          { label: 'Dashboard', to: '/dashboard' as const },
          { label: 'History', to: '/history' as const },
        ]
      : []),
    ...(canApproveLeave
      ? [
          { label: calendarLabel, to: '/team-calendar' as const },
          { label: 'Approvals', to: '/approvals' as const },
        ]
      : []),
    ...(isAdmin
      ? [{ label: 'Admin', to: '/admin' as const }]
      : hasCaoRole(user.roles)
        ? [{ label: 'Settings', to: '/settings' as const }]
        : []),
    { label: 'Help', to: '/help' as const },
  ];
  const showSecondaryNav = !pathname.startsWith('/admin') || items.length > 1;
  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const currentReturnUrl = `${location.pathname}${location.search}`;
  const userIdentity = (
    <>
      <span
        className={
          user.isEmulating
            ? 'min-w-0 max-w-32 sm:max-w-xs'
            : 'hidden min-w-0 sm:block'
        }
      >
        <span className="block truncate text-sm font-semibold">{userName}</span>
        <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-primary-content/85">
          SIGNED IN
        </span>
      </span>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-bold text-secondary-content">
        {initials || '?'}
      </span>
    </>
  );

  return (
    <div className="flex min-h-screen flex-col bg-base-200">
      <header className="border-b border-primary/80 bg-primary text-primary-content shadow-sm py-4 sm:py-6">
        <div className="container">
          <div className="flex items-center justify-between gap-4">
            <Link className="flex min-w-0 items-center gap-2 sm:gap-3" to="/">
              <img
                alt="Leaves"
                className="h-10 w-10 shrink-0"
                src="/leaves-logo.svg"
              />
              <div className="leading-tight">
                <div className="text font-semibold uppercase text-primary-content">
                  Leaves
                </div>
                <div className="hidden text-sm text-primary-content/85 uppercase sm:block">
                  CAES Administrative workspace
                </div>
              </div>
            </Link>

            {isLocalDevelopment ? (
              <LocalRoleSwitcher
                currentReturnUrl={currentReturnUrl}
                isEmulating={user.isEmulating}
                roles={user.roles}
                userName={user.name}
              />
            ) : user.isEmulating ? (
              <details className="dropdown dropdown-end">
                <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg text-right focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-content [&::-webkit-details-marker]:hidden">
                  {userIdentity}
                  <span aria-hidden="true" className="text-primary-content/70">
                    ▾
                  </span>
                </summary>
                <ul className="menu dropdown-content z-30 mt-3 w-56 rounded-2xl border border-base-300 bg-base-100 p-2 text-base-content shadow-2xl">
                  <li>
                    <a
                      className="rounded-xl px-3 py-3"
                      href="/system/endemulate"
                    >
                      End emulation
                    </a>
                  </li>
                </ul>
              </details>
            ) : (
              <div className="flex items-center gap-3 text-right">
                {userIdentity}
              </div>
            )}
          </div>
        </div>
      </header>

      {showSecondaryNav ? (
        <nav className="border-b border-base-300 bg-base-100">
          <div className="container flex gap-1 overflow-x-auto">
            {items.map((item) => (
              <Link
                className="shrink-0 whitespace-nowrap border-b-2 border-transparent px-3 py-4 sm:px-5 text-sm font-semibold text-base-content/70 transition hover:text-base-content data-[status=active]:border-primary data-[status=active]:text-primary"
                key={item.to}
                to={item.to}
              >
                <span>{item.label}</span>
                {item.to === '/approvals' && pendingApprovalCount > 0 ? (
                  <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-xs font-bold text-secondary-content">
                    {pendingApprovalCount}
                  </span>
                ) : null}
              </Link>
            ))}
          </div>
        </nav>
      ) : null}

      <main className="flex-1 pt-6 lg:pt-8">{children}</main>
      <AppFooter />
    </div>
  );
};
