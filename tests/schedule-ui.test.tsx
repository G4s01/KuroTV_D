import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExploreView } from '@/components/explore';
import {
  formatCountdown,
  formatDayTabParts,
  getScheduleItemStatusLabel,
  groupScheduleItemsByTime,
} from '@/components/explore/schedule-utils';
import { RouterProvider } from '@/router';
import { AnimeWorldScraper, parseSchedulePage } from '@/services/scraper';
import { AppStorage } from '@/services/storage/app-storage';
import { ThemeProvider } from '@/theme';
import type { SchedulePageData } from '@/types';

const MOCK_SCHEDULE: SchedulePageData = {
  weekLabel: 'Settimana 14 dic – 20 dic',
  hero: {
    id: 'hero-1',
    title: 'Hero Show',
    poster: 'https://img/hero.jpg',
    episode: 'Episodio 12',
    timeLabel: 'Oggi · 17:30',
    countdownTimestamp: Date.now() + 3_600_000,
    link: 'https://www.animeworld.so/play/hero-1',
  },
  days: [
    {
      dayId: 'fri',
      dayName: 'Venerdì',
      dayLabel: '18 dic',
      count: 1,
      isToday: false,
      items: [
        {
          id: 'fri-1',
          title: 'Friday Anime',
          poster: '',
          episode: 'Episodio 4',
          time: '21:00',
          status: 'Uscito',
          isDone: true,
          isPause: false,
          link: 'https://www.animeworld.so/play/fri-1',
        },
      ],
    },
    {
      dayId: 'sat',
      dayName: 'Sabato',
      dayLabel: '19 dic',
      count: 4,
      isToday: true,
      items: [
        {
          id: 'sat-late',
          title: 'Late Show',
          poster: '',
          episode: 'Episodio 2',
          time: '19:30',
          status: 'Alle 19:30',
          isDone: false,
          isPause: false,
          link: 'https://www.animeworld.so/play/sat-late',
        },
        {
          id: 'sat-tbd',
          title: 'Paused Show',
          poster: '',
          episode: 'Episodio 5',
          time: '',
          status: '',
          isDone: false,
          isPause: true,
          link: 'https://www.animeworld.so/play/sat-tbd',
        },
        {
          id: 'sat-1730-b',
          title: 'Zeta Show',
          poster: '',
          episode: 'Episodio 7',
          time: '17:30',
          status: 'Alle 17:30',
          isDone: false,
          isPause: false,
          link: 'https://www.animeworld.so/play/sat-1730-b',
        },
        {
          id: 'sat-1730-a',
          title: 'Alpha Show',
          poster: '',
          episode: 'Episodio 3',
          time: '17:30',
          status: 'Alle 17:30',
          isDone: false,
          isPause: false,
          link: 'https://www.animeworld.so/play/sat-1730-a',
        },
      ],
    },
  ],
  unscheduled: [
    {
      id: 'unk-1',
      title: 'Irregular Release',
      poster: '',
      episode: 'Ep. 10',
      tag: 'ITA',
      link: 'https://www.animeworld.so/play/unk-1',
    },
  ],
};

function renderExplore() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <RouterProvider>
          <ExploreView />
        </RouterProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe('Schedule utils & parser ordering', () => {
  it('groups items chronologically by time slot and marks next slot on today', () => {
    const slots = groupScheduleItemsByTime(MOCK_SCHEDULE.days[1].items, true);
    expect(slots.map((s) => s.timeLabel)).toEqual(['17:30', '19:30', '--:--']);
    expect(slots[0].isNext).toBe(true);
    expect(slots[0].items.map((i) => i.title)).toEqual(['Alpha Show', 'Zeta Show']);
    expect(slots[1].isNext).toBe(false);
    expect(slots[2].allPaused).toBe(true);
  });

  it('formats day tab labels, countdowns and clean status labels', () => {
    expect(formatDayTabParts(MOCK_SCHEDULE.days[1])).toEqual({
      abbr: 'SAB',
      dateNum: '19',
      shortLabel: 'SAB 19',
    });
    expect(formatCountdown(1_000_000 + 3661, 1_000_000_000)).toBe('01:01:01');
    expect(
      getScheduleItemStatusLabel(MOCK_SCHEDULE.days[1].items[2], true)
    ).toBe('PROSSIMO');
    expect(
      getScheduleItemStatusLabel(MOCK_SCHEDULE.days[1].items[0], false)
    ).toBe('IN ARRIVO');
    expect(
      getScheduleItemStatusLabel(MOCK_SCHEDULE.days[0].items[0], false)
    ).toBe('USCITO');
  });

  it('sorts out-of-order HTML schedule rows chronologically inside parseSchedulePage', () => {
    const html = `
      <section class="sch-day is-today" data-name="Sabato" data-label="19 dic">
        <ul>
          <li class="sch-row" data-time="20:00">
            <a class="sch-item" href="/play/late.1"></a>
            <div class="sch-ct">Late</div>
          </li>
          <li class="sch-row">
            <a class="sch-item" href="/play/tbd.2"></a>
            <div class="sch-ct">NoTime</div>
          </li>
          <li class="sch-row" data-time="14:00">
            <a class="sch-item" href="/play/early.3"></a>
            <div class="sch-ct">Early</div>
          </li>
        </ul>
      </section>
    `;
    const parsed = parseSchedulePage(html, 'https://www.animeworld.so');
    expect(parsed.days[0].dayId).toBe('sabato');
    expect(parsed.days[0].items.map((i) => i.title)).toEqual([
      'Early',
      'Late',
      'NoTime',
    ]);
  });
});

describe('ExploreView desktop schedule UI', () => {
  beforeEach(() => {
    AppStorage.clearAll();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders day tabs, chronological time-slot timeline, hero and unscheduled section', async () => {
    vi.spyOn(AnimeWorldScraper, 'getSchedule').mockResolvedValue(MOCK_SCHEDULE);

    renderExplore();

    await waitFor(() => {
      expect(screen.getByText('Hero Show')).toBeInTheDocument();
    });

    expect(screen.getByRole('tab', { name: /SAB 19|Sabato 19 dic/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    const timeline = screen.getByRole('list', { name: 'TIMELINE ORARIA' });
    const rows = within(timeline).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('17:30')).toBeInTheDocument();
    expect(within(rows[0]).getByText('2 TITOLI')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Alpha Show')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Zeta Show')).toBeInTheDocument();
    expect(within(rows[1]).getByText('19:30')).toBeInTheDocument();
    expect(within(rows[2]).getByText('N/D')).toBeInTheDocument();
    expect(within(rows[2]).getByText('IN PAUSA')).toBeInTheDocument();

    expect(screen.getByText('SENZA DATA FISSA')).toBeInTheDocument();
    expect(screen.getByText('Irregular Release')).toBeInTheDocument();

    // Switch to Friday tab
    fireEvent.click(screen.getByRole('tab', { name: /Venerdì 18 dic/i }));
    await waitFor(() => {
      expect(screen.getByText('Friday Anime')).toBeInTheDocument();
    });
    expect(screen.queryByText('Hero Show')).not.toBeInTheDocument();

    // Switch to weekly grid and back to a day column
    fireEvent.click(screen.getByRole('button', { name: 'SETTIMANA' }));
    expect(screen.getByLabelText('VISTA SETTIMANALE')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle(/APRI SABATO IN VISTA GIORNALIERA/i));
    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'TIMELINE ORARIA' })).toBeInTheDocument();
      expect(screen.getByText('Hero Show')).toBeInTheDocument();
    });
  });
});
