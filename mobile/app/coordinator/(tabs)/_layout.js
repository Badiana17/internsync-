import AppTabs from '../../../src/components/AppTabs';

const routes = [
  ['index', 'My Students', 'people-outline'],
  ['approvals', 'Approvals', 'checkmark-done-outline'],
  ['reports', 'Reports', 'bar-chart-outline'],
  ['profile', 'Profile', 'person-outline'],
];

export default function CoordinatorTabs() {
  return <AppTabs routes={routes} />;
}
