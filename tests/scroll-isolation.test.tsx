import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/components';
import { RecommendedCarouselSection } from '@/components/home/RecommendedCarouselSection';
import { RouterProvider } from '@/router';
import { AnimeWorldScraper } from '@/services/scraper';
import { desktopStorageAdapter } from '@/services/storage/storage-adapter';
import { UpdaterService } from '@/services/updater';
import { ThemeProvider } from '@/theme';
import type { AnimeItem } from '@/types';

function renderAppShell() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterProvider>
          <AppShell />
        </RouterProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

const SAMPLE_ITEMS: AnimeItem[] = [
  { id: 'anime-1', title: 'One', link: 'https://www.animeworld.ac/play/one', thumbnail: '', genres: [] },
  { id: 'anime-2', title: 'Two', link: 'https://www.animeworld.ac/play/two', thumbnail: '', genres: [] },
  { id: 'anime-3', title: 'Three', link: 'https://www.animeworld.ac/play/three', thumbnail: '', genres: [] },
];

beforeEach(() => {
  localStorage.clear();
  desktopStorageAdapter.resetForTesting();
  vi.restoreAllMocks();
  vi.spyOn(UpdaterService, 'checkForUpdates').mockResolvedValue({
    isUpdateAvailable: false,
    currentVersion: '1.0.0',
  });
  vi.spyOn(AnimeWorldScraper, 'getHomePage').mockResolvedValue({
    sliders: SAMPLE_ITEMS,
    all: SAMPLE_ITEMS,
    subITA: [],
    dubbed: [],
    trending: [],
    ongoing: [],
    newAdded: [],
    upcoming: [],
    upcomingTitle: 'IN ARRIVO',
    topAnime: [],
  });
  vi.spyOn(AnimeWorldScraper, 'getSchedule').mockResolvedValue({
    weekLabel: 'SETTIMANA TEST',
    days: [],
    unscheduled: [],
  });
});

describe('Route scroll container isolation', () => {
  it('isolates scroll state between Home, Settings, and secondary routes', () => {
    renderAppShell();

    const mainEl = screen.getByRole('main');
    const homePane = screen.getByRole('region', { name: 'HOME' });
    expect(homePane.parentElement).toBe(mainEl);

    // Scroll Home pane down
    homePane.scrollTop = 434;
    fireEvent.scroll(homePane);

    // Navigate to Settings
    fireEvent.click(screen.getByRole('button', { name: 'IMPOSTAZIONI' }));
    const settingsSection = screen.getByRole('region', { name: 'IMPOSTAZIONI' });
    const settingsPane = settingsSection.parentElement!;
    expect(settingsPane).not.toBe(homePane);
    expect(settingsPane.parentElement).toBe(mainEl);
    expect(settingsPane.scrollTop).toBe(0);
    expect(mainEl.scrollTop).toBe(0);

    // Scroll Settings pane down, enter subpage, verify subpage starts at 0
    settingsPane.scrollTop = 260;
    fireEvent.scroll(settingsPane);
    fireEvent.click(screen.getByTestId('settings-row-source'));
    const sourcePane = screen.getByRole('region', { name: 'SORGENTE E DOMINIO' }).parentElement!;
    expect(sourcePane).not.toBe(settingsPane);
    expect(sourcePane.scrollTop).toBe(0);

    // Back to Settings hub -> fresh pane starts at 0
    fireEvent.click(screen.getByTestId('settings-back-btn'));
    const returnedSettingsPane = screen.getByRole('region', { name: 'IMPOSTAZIONI' }).parentElement!;
    expect(returnedSettingsPane.scrollTop).toBe(0);

    // Navigate to Favorites -> isolated fixed pane
    fireEvent.click(screen.getByRole('button', { name: 'PREFERITI' }));
    const favoritesPane = screen.getByRole('region', { name: 'PREFERITI' });
    expect(favoritesPane).not.toBe(homePane);
    expect(favoritesPane.scrollTop).toBe(0);

    // Return to Home -> restores Home scrollTop even if display:none reset it to 0
    homePane.scrollTop = 0;
    fireEvent.click(screen.getByRole('button', { name: 'HOME' }));
    expect(homePane.scrollTop).toBe(434);
  });

  it('resets Home scrollTop to 0 when activating search', () => {
    renderAppShell();

    const homePane = screen.getByRole('region', { name: 'HOME' });
    homePane.scrollTop = 620;
    fireEvent.scroll(homePane);

    const searchInput = screen.getByRole('searchbox', { name: 'CERCA ANIME' });
    fireEvent.focus(searchInput);

    expect(homePane.scrollTop).toBe(0);
  });

  it('scrolls RecommendedCarouselSection horizontally without calling scrollIntoView', () => {
    const scrollIntoViewSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;
    const scrollToSpy = vi.fn();

    const { rerender } = render(
      <ThemeProvider>
        <RecommendedCarouselSection
          recommendedList={SAMPLE_ITEMS}
          safeFocusedIndex={0}
          onSelectRecommended={() => {}}
        />
      </ThemeProvider>
    );

    const firstCard = screen.getByRole('button', { name: /RACCOMANDATO NUMERO 1/i });
    const track = firstCard.parentElement!;
    track.scrollTo = scrollToSpy;

    // Initial mount must not scroll
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
    expect(scrollToSpy).not.toHaveBeenCalled();

    Object.defineProperty(track, 'scrollLeft', { value: 0, configurable: true });
    Object.defineProperty(track, 'clientWidth', { value: 260, configurable: true });
    const thirdCard = screen.getByRole('button', { name: /RACCOMANDATO NUMERO 3/i });
    Object.defineProperty(thirdCard, 'offsetLeft', { value: 500, configurable: true });
    Object.defineProperty(thirdCard, 'offsetWidth', { value: 240, configurable: true });

    rerender(
      <ThemeProvider>
        <RecommendedCarouselSection
          recommendedList={SAMPLE_ITEMS}
          safeFocusedIndex={2}
          onSelectRecommended={() => {}}
        />
      </ThemeProvider>
    );

    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
    expect(scrollToSpy).toHaveBeenCalledWith({
      left: 500 + 240 - 260 + 8,
      behavior: 'smooth',
    });
  });
});
