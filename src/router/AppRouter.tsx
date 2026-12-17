import React from 'react';
import { AppStorage } from '@/services/storage/app-storage';
import { isPrimaryTabRoute, type AppRoute, type PrimaryTab } from './types';

export interface RouterContextValue {
  currentRoute: AppRoute;
  activeTab: PrimaryTab;
  stack: AppRoute[];
  canGoBack: boolean;
  isHistoryEnabled: boolean;
  setHistoryEnabled: (enabled: boolean) => void;
  switchTab: (tab: PrimaryTab) => void;
  navigate: (route: AppRoute) => void;
  replace: (route: AppRoute) => void;
  goBack: () => boolean;
}

const DEFAULT_ROUTE: AppRoute = { name: 'home' };

export const RouterContext = React.createContext<RouterContextValue>({
  currentRoute: DEFAULT_ROUTE,
  activeTab: 'home',
  stack: [DEFAULT_ROUTE],
  canGoBack: false,
  isHistoryEnabled: true,
  setHistoryEnabled: () => {},
  switchTab: () => {},
  navigate: () => {},
  replace: () => {},
  goBack: () => false,
});

export interface RouterProviderProps {
  children: React.ReactNode;
  initialHistoryEnabled?: boolean;
}

export function RouterProvider({
  children,
  initialHistoryEnabled,
}: RouterProviderProps) {
  const [stack, setStack] = React.useState<AppRoute[]>([DEFAULT_ROUTE]);
  const [activeTab, setActiveTab] = React.useState<PrimaryTab>('home');
  const [isHistoryEnabled, setIsHistoryEnabled] = React.useState<boolean>(() =>
    initialHistoryEnabled !== undefined ? initialHistoryEnabled : AppStorage.isHistoryEnabled()
  );

  React.useEffect(() => {
    return AppStorage.addSettingsListener(() => {
      setIsHistoryEnabled(AppStorage.isHistoryEnabled());
    });
  }, []);

  const currentRoute = stack[stack.length - 1] ?? DEFAULT_ROUTE;

  // Guard: if History retention becomes disabled while viewing History, return to Home
  React.useEffect(() => {
    if (!isHistoryEnabled && currentRoute.name === 'history') {
      setActiveTab('home');
      setStack([DEFAULT_ROUTE]);
    }
  }, [isHistoryEnabled, currentRoute.name]);

  const switchTab = React.useCallback(
    (tab: PrimaryTab) => {
      const safeTab: PrimaryTab = tab === 'history' && !isHistoryEnabled ? 'home' : tab;
      setActiveTab(safeTab);
      setStack([{ name: safeTab }]);
    },
    [isHistoryEnabled]
  );

  const navigate = React.useCallback(
    (route: AppRoute) => {
      if (route.name === 'history' && !isHistoryEnabled) {
        switchTab('home');
        return;
      }
      if (isPrimaryTabRoute(route)) {
        switchTab(route.name);
        return;
      }
      setStack((prev) => [...prev, route]);
    },
    [isHistoryEnabled, switchTab]
  );

  const replace = React.useCallback(
    (route: AppRoute) => {
      if (route.name === 'history' && !isHistoryEnabled) {
        switchTab('home');
        return;
      }
      if (isPrimaryTabRoute(route)) {
        setActiveTab(route.name);
      }
      setStack((prev) => {
        if (prev.length <= 1) return [route];
        return [...prev.slice(0, -1), route];
      });
    },
    [isHistoryEnabled, switchTab]
  );

  const goBack = React.useCallback(() => {
    if (stack.length > 1) {
      const nextStack = stack.slice(0, -1);
      const top = nextStack[nextStack.length - 1];
      if (top && isPrimaryTabRoute(top)) {
        setActiveTab(top.name);
      }
      setStack(nextStack);
      return true;
    }

    // Tablet-style rule: backing out from a secondary tab returns to Home
    if (currentRoute.name !== 'home') {
      setActiveTab('home');
      setStack([DEFAULT_ROUTE]);
      return true;
    }

    return false;
  }, [stack, currentRoute.name]);

  const canGoBack = stack.length > 1 || currentRoute.name !== 'home';

  const value = React.useMemo<RouterContextValue>(
    () => ({
      currentRoute,
      activeTab,
      stack,
      canGoBack,
      isHistoryEnabled,
      setHistoryEnabled: setIsHistoryEnabled,
      switchTab,
      navigate,
      replace,
      goBack,
    }),
    [
      currentRoute,
      activeTab,
      stack,
      canGoBack,
      isHistoryEnabled,
      switchTab,
      navigate,
      replace,
      goBack,
    ]
  );

  return React.createElement(RouterContext.Provider, { value }, children);
}

export function useRouter(): RouterContextValue {
  return React.useContext(RouterContext);
}
