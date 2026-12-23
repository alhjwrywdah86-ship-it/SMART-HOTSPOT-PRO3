import React from 'react';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BackupsView, HelpView, SettingsView } from './components/views/BackupsSettingsHelpView';
import { CaptivePortalView } from './components/views/CaptivePortalView';
import { CardsView } from './components/views/CardsView';
import { CloudAuthPanel } from './components/views/CloudAuthPanel';
import { DashboardView } from './components/views/DashboardView';
import { NetworksView } from './components/views/NetworksView';
import { PackagesView } from './components/views/PackagesView';
import { RoutersView } from './components/views/RoutersView';
import { ReportsView, SalesView } from './components/views/SalesReportsView';
import { StaffView } from './components/views/StaffView';
import { SessionsView, SubscribersView } from './components/views/SubscribersSessionsView';
import { SuperAdminView } from './components/views/SuperAdminView';
import { WireGuardView } from './components/views/WireGuardView';
import { AppStateProvider, useAppState } from './context/AppStateContext';
import { FirebaseProvider } from './context/FirebaseContext';

const RouteViewport: React.FC = () => {
  const { activeRoute, session } = useAppState();

  if (session.role === 'subscriber') {
    return <CaptivePortalView />;
  }

  switch (activeRoute) {
    case 'super_admin':
      return session.role === 'super_admin' ? <SuperAdminView /> : <DashboardView />;
    case 'cloud':
      return <CloudAuthPanel />;
    case 'networks':
      return <NetworksView />;
    case 'routers':
      return <RoutersView />;
    case 'wireguard':
      return <WireGuardView />;
    case 'cards':
      return <CardsView />;
    case 'packages':
      return <PackagesView />;
    case 'subscribers':
      return <SubscribersView />;
    case 'sessions':
      return <SessionsView />;
    case 'sales':
      return <SalesView />;
    case 'reports':
      return <ReportsView />;
    case 'staff':
      return <StaffView />;
    case 'portal':
      return <CaptivePortalView />;
    case 'settings':
      return <SettingsView />;
    case 'backups':
      return <BackupsView />;
    case 'help':
      return <HelpView />;
    case 'dashboard':
    default:
      return <DashboardView />;
  }
};

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <AppStateProvider>
          <AppShell>
            <RouteViewport />
          </AppShell>
        </AppStateProvider>
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
