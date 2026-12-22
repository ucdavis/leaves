import {
  BuildingOffice2Icon,
  UserGroupIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/outline';
import { ManagementLayout } from '@/shared/settings/ManagementLayout.tsx';

const settingsTabs = [
  {
    icon: BuildingOffice2Icon,
    label: 'Departments',
    to: '/settings/departments',
  },
  { icon: UserGroupIcon, label: 'Faculty', to: '/settings/faculty' },
  {
    icon: ShieldCheckIcon,
    label: 'Manage Roles',
    to: '/settings/manage-roles',
  },
] as const;

export function SettingsLayout() {
  return <ManagementLayout tabs={settingsTabs} />;
}
