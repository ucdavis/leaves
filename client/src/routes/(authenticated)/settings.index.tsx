import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/(authenticated)/settings/')({
  loader: () => {
    throw redirect({ replace: true, to: '/settings/departments' });
  },
});
