import React from 'react';
import { AppStorage } from '@/services/storage/app-storage';

export interface CardDimensionsOptions {
  paddingHorizontal?: number;
  gap?: number;
  minCardWidth?: number;
  maxColumns?: number;
}

export interface ComputeResponsiveLayoutOptions {
  compactMode?: boolean;
}

export interface ResponsiveLayout {
  width: number;
  height: number;
  isDesktopWide: boolean;
  isLandscape: boolean;
  railWidth: number;
  contentWidth: number;
  numColumns: number;
  cardWidth: number;
  cardHeight: number;
  isMasterDetail: boolean;
  leftMasterWidth: number;
  rightDetailWidth: number;
  episodeColumns: number;
  portraitEpisodeColumns: number;
  getCardDimensions: (options?: CardDimensionsOptions) => {
    numColumns: number;
    cardWidth: number;
    cardHeight: number;
  };
}

export const DESKTOP_RAIL_WIDTH = 76;
export const MASTER_DETAIL_MIN_WIDTH = 900;

/**
 * Pure calculation function for desktop Tablet-Style responsive layout.
 */
export function computeResponsiveLayout(
  width: number,
  height: number,
  layoutOptions?: ComputeResponsiveLayoutOptions
): ResponsiveLayout {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1280;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 800;
  const isCompact = Boolean(layoutOptions?.compactMode);

  const isDesktopWide = safeWidth >= MASTER_DETAIL_MIN_WIDTH;
  const isLandscape = safeWidth >= safeHeight;

  const railWidth = DESKTOP_RAIL_WIDTH;
  const contentWidth = Math.max(0, safeWidth - railWidth);

  const getCardDimensions = (options?: CardDimensionsOptions) => {
    const padding = options?.paddingHorizontal ?? (isCompact ? 18 : 24);
    const gap = isCompact
      ? options?.gap !== undefined
        ? Math.max(8, Math.round(options.gap * 0.75))
        : 10
      : (options?.gap ?? 14);
    const minWidth = isCompact
      ? options?.minCardWidth !== undefined
        ? Math.max(118, Math.round(options.minCardWidth * 0.8))
        : 136
      : (options?.minCardWidth ?? 170);
    const maxCols = isCompact
      ? options?.maxColumns !== undefined
        ? options.maxColumns + 2
        : 9
      : (options?.maxColumns ?? 7);

    const cols = Math.max(
      2,
      Math.min(maxCols, Math.floor((contentWidth - padding * 2 + gap) / (minWidth + gap)))
    );

    const totalPadding = padding * 2;
    const totalGaps = gap * (cols - 1);
    const cardW = Math.max(110, Math.floor((contentWidth - totalPadding - totalGaps) / cols));
    const cardH = Math.floor(cardW * 1.45);

    return {
      numColumns: cols,
      cardWidth: cardW,
      cardHeight: cardH,
    };
  };

  const defaultCards = getCardDimensions();

  // Master-Detail split on AnimeDetail when window width >= 900px
  const isMasterDetail = isDesktopWide;
  const leftMasterWidth = isMasterDetail
    ? Math.min(420, Math.max(340, Math.floor(contentWidth * 0.35)))
    : contentWidth;
  const rightDetailWidth = isMasterDetail
    ? Math.max(0, contentWidth - leftMasterWidth - 1)
    : contentWidth;

  const episodeColumns = isMasterDetail
    ? Math.max(
        4,
        Math.min(isCompact ? 10 : 8, Math.floor(rightDetailWidth / (isCompact ? 70 : 84)))
      )
    : 4;

  const portraitEpisodeColumns = Math.max(
    4,
    Math.min(isCompact ? 10 : 8, Math.floor((Math.min(contentWidth, 960) - 32) / (isCompact ? 70 : 84)))
  );

  return {
    width: safeWidth,
    height: safeHeight,
    isDesktopWide,
    isLandscape,
    railWidth,
    contentWidth,
    numColumns: defaultCards.numColumns,
    cardWidth: defaultCards.cardWidth,
    cardHeight: defaultCards.cardHeight,
    isMasterDetail,
    leftMasterWidth,
    rightDetailWidth,
    episodeColumns,
    portraitEpisodeColumns,
    getCardDimensions,
  };
}

export function useResponsiveLayout(): ResponsiveLayout {
  const [size, setSize] = React.useState<{ width: number; height: number }>(() => {
    if (typeof window === 'undefined') {
      return { width: 1280, height: 800 };
    }
    return {
      width: window.innerWidth || 1280,
      height: window.innerHeight || 800,
    };
  });
  const [compactMode, setCompactMode] = React.useState<boolean>(() =>
    Boolean(AppStorage.getSettings().compactMode)
  );

  React.useEffect(() => {
    const unsubscribe = AppStorage.addSettingsListener((settings) => {
      setCompactMode(Boolean(settings.compactMode));
    });
    if (typeof window === 'undefined') {
      return unsubscribe;
    }
    const onResize = () => {
      setSize({
        width: window.innerWidth || 1280,
        height: window.innerHeight || 800,
      });
    };
    window.addEventListener('resize', onResize);
    return () => {
      unsubscribe();
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return React.useMemo(
    () => computeResponsiveLayout(size.width, size.height, { compactMode }),
    [size.width, size.height, compactMode]
  );
}
