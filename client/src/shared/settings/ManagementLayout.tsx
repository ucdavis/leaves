import {
  Link,
  Outlet,
  useRouterState,
  type LinkProps,
} from '@tanstack/react-router';
import type { ComponentType, SVGProps } from 'react';

type ManagementTab = {
  exact?: boolean;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  to: NonNullable<LinkProps['to']>;
};

export function ManagementLayout({ tabs }: { tabs: readonly ManagementTab[] }) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  return (
    <div className="bg-base-200">
      <section className="py-8">
        <div className="container">
          <nav className="overflow-x-auto">
            <div className="grid grid-cols-2 sm:flex bg-base-100 border border-primary/10 min-w-full gap-2 rounded-sm p-1">
              {tabs.map((tab) => {
                const isActive = tab.exact
                  ? pathname === tab.to
                  : pathname.startsWith(tab.to);
                const Icon = tab.icon;
                return (
                  <Link
                    activeOptions={{ exact: tab.exact }}
                    className={`admin-tab flex min-w-0 flex-1 items-center justify-center gap-2 rounded-sm px-4 py-3 text-center font-semibold transition ${isActive ? 'bg-primary text-primary-content' : 'text-base-content/70 hover:bg-base-200 hover:text-base-content'}`}
                    key={tab.to}
                    to={tab.to}
                  >
                    <Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
                    <span>{tab.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </section>
      <main className="container">
        <Outlet />
      </main>
    </div>
  );
}
