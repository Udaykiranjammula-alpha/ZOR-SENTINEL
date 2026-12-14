import { useRoute } from '../../lib/router';
import { OverviewPage } from './OverviewPage';
import { ProcessorPage } from './ProcessorPage';
import { GraphicsPage } from './GraphicsPage';
import { MemoryPage } from './MemoryPage';
import { StoragePage } from './StoragePage';
import { NetworkPage } from './NetworkPage';
import { ThermalsPage } from './ThermalsPage';
import { BatteryPage } from './BatteryPage';
import { ProcessesPage } from './ProcessesPage';
import { ServicesPage } from './ServicesPage';
import { StartupPage } from './StartupPage';
import { AnalyticsPage } from './AnalyticsPage';
import { AlertsPage } from './AlertsPage';
import { RemotePage } from './RemotePage';
import { SettingsPage } from './SettingsPage';

function renderPage(route: ReturnType<typeof useRoute>) {
  switch (route.page) {
    case 'overview':
      return <OverviewPage />;
    case 'processor':
      return <ProcessorPage />;
    case 'graphics':
      return <GraphicsPage />;
    case 'memory':
      return <MemoryPage />;
    case 'storage':
      return <StoragePage />;
    case 'network':
      return <NetworkPage />;
    case 'thermals':
      return <ThermalsPage />;
    case 'battery':
      return <BatteryPage />;
    case 'processes':
      return <ProcessesPage query={route.query} />;
    case 'services':
      return <ServicesPage />;
    case 'startup':
      return <StartupPage />;
    case 'analytics':
      return <AnalyticsPage />;
    case 'alerts':
      return <AlertsPage />;
    case 'remote':
      return <RemotePage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <OverviewPage />;
  }
}

export function PageRouter() {
  const route = useRoute();
  return (
    <div key={route.page} className="page-enter">
      {renderPage(route)}
    </div>
  );
}
