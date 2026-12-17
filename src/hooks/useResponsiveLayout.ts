import React from 'react';

export interface CardDimensionsOptions {
  paddingHorizontal?: number;
  gap?: number;
  minCardWidth?: number;
  maxColumns?: number;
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
export function computeResponsiveLayout(width: number, height: number): ResponsiveLayout {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1280;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 800;

  const isDesktopWide = safeWidth >= MASTER_DETAIL_MIN_WIDTH;
  const isLandscape = safeWidth >= safeHeight;

  const railWidth = DESKTOP_RAIL_WIDTH;
  const contentWidth = Math.max(0, safeWidth - railWidth);

  const getCardDimensions = (options?: CardDimensionsOptions) => {
    const padding = options?.paddingHorizontal ?? 24;
    const gap = options?.gap ?? 14;
    const minWidth = options?.minCardWidth ?? 170;
    const maxCols = options?.maxColumns ?? 7;

    const cols = Math.max(
      2,
      Math.min(maxCols, Math.floor((contentWidth - padding * 2 + gap) / (minWidth + gap)))
    );

    const totalPadding = padding * 2;
    const totalGaps = gap * (cols - 1);
    const cardW = Math.max(120, Math.floor((contentWidth - totalPadding - totalGaps) / cols));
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
    ? Math.max(4, Math.min(8, Math.floor(rightDetailWidth / 84)))
    : 4;

  const portraitEpisodeColumns = Math.max(
    4,
    Math.min(8, Math.floor((Math.min(contentWidth, 960) - 32) / 84))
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

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setSize({
        width: window.innerWidth || 1280,
        height: window.innerHeight || 800,
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return React.useMemo(
    () => computeResponsiveLayout(size.width, size.height),
    [size.width, size.height]
  );
}
