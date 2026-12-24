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

  const stackRef = React.useRef<AppRoute[]>(stack);
  const isHistoryEnabledRef = React.useRef<boolean>(isHistoryEnabled);

  React.useEffect(() => {
    return AppStorage.addSettingsListener(() => {
      const enabled = AppStorage.isHistoryEnabled();
      isHistoryEnabledRef.current = enabled;
      setIsHistoryEnabled(enabled);
    });
  }, []);

  const currentRoute = stack[stack.length - 1] ?? DEFAULT_ROUTE;

  // Guard: if History retention becomes disabled while viewing History, return to Home
  React.useEffect(() => {
    if (!isHistoryEnabled && currentRoute.name === 'history') {
      const nextStack: AppRoute[] = [DEFAULT_ROUTE];
      stackRef.current = nextStack;
      setActiveTab('home');
      setStack(nextStack);
    }
  }, [isHistoryEnabled, currentRoute.name]);

  const switchTab = React.useCallback((tab: PrimaryTab) => {
    const safeTab: PrimaryTab =
      tab === 'history' && !isHistoryEnabledRef.current ? 'home' : tab;
    const nextStack: AppRoute[] = [{ name: safeTab }];
    stackRef.current = nextStack;
    setActiveTab(safeTab);
    setStack(nextStack);
  }, []);

  const navigate = React.useCallback(
    (route: AppRoute) => {
      if (route.name === 'history' && !isHistoryEnabledRef.current) {
        switchTab('home');
        return;
      }
      if (isPrimaryTabRoute(route)) {
        switchTab(route.name);
        return;
      }
      const nextStack = [...stackRef.current, route];
      stackRef.current = nextStack;
      setStack(nextStack);
    },
    [switchTab]
  );

  const replace = React.useCallback(
    (route: AppRoute) => {
      if (route.name === 'history' && !isHistoryEnabledRef.current) {
        switchTab('home');
        return;
      }
      if (isPrimaryTabRoute(route)) {
        setActiveTab(route.name);
      }
      const prev = stackRef.current;
      const prevTop = prev[prev.length - 1];
      const prevParent = prev.length >= 2 ? prev[prev.length - 2] : undefined;
      const collapsesParentAnime =
        route.name === 'anime' &&
        prevTop?.name === 'player' &&
        prevParent?.name === 'anime' &&
        prevParent.animeId === route.animeId;
      const nextStack =
        prev.length <= 1
          ? [route]
          : collapsesParentAnime
            ? [...prev.slice(0, -2), route]
            : [...prev.slice(0, -1), route];
      stackRef.current = nextStack;
      setStack(nextStack);
    },
    [switchTab]
  );

  const goBack = React.useCallback(() => {
    const prev = stackRef.current;
    if (prev.length > 1) {
      const nextStack = prev.slice(0, -1);
      const top = nextStack[nextStack.length - 1];
      stackRef.current = nextStack;
      if (top && isPrimaryTabRoute(top)) {
        setActiveTab(top.name);
      }
      setStack(nextStack);
      return true;
    }

    const active = prev[prev.length - 1] ?? DEFAULT_ROUTE;
    // Tablet-style rule: backing out from a secondary tab returns to Home
    if (active.name !== 'home') {
      const nextStack: AppRoute[] = [DEFAULT_ROUTE];
      stackRef.current = nextStack;
      setActiveTab('home');
      setStack(nextStack);
      return true;
    }

    return false;
  }, []);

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
