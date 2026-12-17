import {
  BuildingOffice2Icon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';
import { ManagementLayout } from '@/shared/settings/ManagementLayout.tsx';

const settingsTabs = [
  {
    icon: BuildingOffice2Icon,
    label: 'Departments',
    to: '/settings/departments',
  },
  { icon: UserGroupIcon, label: 'Faculty', to: '/settings/faculty' },
] as const;

export function SettingsLayout() {
  return <ManagementLayout tabs={settingsTabs} />;
}
