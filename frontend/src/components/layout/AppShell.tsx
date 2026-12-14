import { useEffect, useRef, useState } from 'react';
import { usePreferences } from '../../lib/store/preferences';
import { useRoute } from '../../lib/router';
import { Sidebar } from './Sidebar';
import { Toolbar } from './Toolbar';
import { MobileNav } from './MobileNav';
import { PageRouter } from '../pages/PageRouter';

export function AppShell() {
  const collapsed = usePreferences((state) => state.sidebarCollapsed);
  const [mobileMenu, setMobileMenu] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const route = useRoute();

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [route.page]);

  return (
    <div className={`app-shell ${collapsed ? 'collapsed' : ''}`}>
      <Sidebar />
      <div className="flex h-full min-w-0 flex-col">
        <Toolbar onMenu={() => setMobileMenu(true)} />
        <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto pb-14 lg:pb-0" id="main">
          <PageRouter />
        </main>
      </div>
      <MobileNav open={mobileMenu} onOpenChange={setMobileMenu} />
    </div>
  );
}
