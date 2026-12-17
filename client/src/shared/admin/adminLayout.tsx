import { ManagementLayout } from '@/shared/settings/ManagementLayout.tsx';
import {
  BuildingOffice2Icon,
  ChartBarSquareIcon,
  ShieldCheckIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';

const adminTabs = [
  { exact: true, icon: ChartBarSquareIcon, label: 'Status', to: '/admin' },
  { icon: UserGroupIcon, label: 'Faculty', to: '/admin/faculty' },
  { icon: ShieldCheckIcon, label: 'Manage Admin', to: '/admin/manage-users' },
  { icon: BuildingOffice2Icon, label: 'Departments', to: '/admin/departments' },
] as const;

export function AdminLayout() {
  return <ManagementLayout tabs={adminTabs} />;
}
