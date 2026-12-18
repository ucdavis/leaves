import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  defaultParseSearch,
  defaultStringifySearch,
} from '@tanstack/react-router';
import { expect, test } from 'vitest';
import {
  departmentRouteSearchOptions,
  validateDepartmentSearch,
} from '@/shared/settings/departmentSearch.ts';

const codes = ['123456', '001234', '0', 'DEPT'];

test.each(codes)('preserves direct department code %s as text', (code) => {
  expect(
    validateDepartmentSearch(defaultParseSearch(`?peopleFor=${code}`))
  ).toEqual({ peopleFor: code });
});

test.each(codes)('preserves generated department code %s on reload', (code) => {
  const url = defaultStringifySearch({ peopleFor: code });
  expect(validateDepartmentSearch(defaultParseSearch(url))).toEqual({
    peopleFor: code,
  });
});

test.each([
  '',
  '?peopleFor=',
  '?peopleFor=%20%20',
  '?peopleFor=123&peopleFor=456',
])(
  'does not select a roster for missing, empty or repeated values: %s',
  (url) => {
    expect(
      validateDepartmentSearch(defaultParseSearch(url)).peopleFor
    ).toBeUndefined();
  }
);

test.each([true, false, null, {}, [], ['123', '456'], 1.5, 9_007_199_254_740_992])(
  'rejects invalid or unsafe identifier values: %j',
  (peopleFor) => {
    expect(validateDepartmentSearch({ peopleFor })).toEqual({});
  }
);

test.each([
  '1e3',
  'true',
  'null',
  '"unfinished',
  'A&B',
  '"quoted"',
  '9007199254740993',
])('preserves literal or generated text %s', (code) => {
  const url = defaultStringifySearch({ peopleFor: code });
  expect(validateDepartmentSearch(defaultParseSearch(url))).toEqual({
    peopleFor: code,
  });
});

function departmentRouter(initialPath: string) {
  const root = createRootRoute();
  const admin = createRoute({
    ...departmentRouteSearchOptions,
    getParentRoute: () => root,
    path: '/admin/departments',
  });
  const settings = createRoute({
    ...departmentRouteSearchOptions,
    getParentRoute: () => root,
    path: '/settings/departments',
  });
  return createRouter({
    history: createMemoryHistory({ initialEntries: [initialPath] }),
    routeTree: root.addChildren([admin, settings]),
  });
}

for (const path of ['/admin/departments', '/settings/departments'] as const) {
  test.each(codes)(
    `${path} preserves direct and generated roster links for %s`,
    async (code) => {
      const router = departmentRouter(`${path}?peopleFor=${code}`);
      await router.load();
      expect(router.state.matches.at(-1)?.search).toEqual({ peopleFor: code });
      await router.navigate({ search: {}, to: path });
      await router.navigate({ search: { peopleFor: code }, to: path });
      const reloaded = departmentRouter(router.history.location.href);
      await reloaded.load();
      expect(reloaded.state.matches.at(-1)?.search).toEqual({
        peopleFor: code,
      });
    }
  );
}
