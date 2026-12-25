import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AniSkipButton } from '@/components/AniSkipButton';
import { ServerBottomSheet } from '@/components/ServerBottomSheet';
import {
  AUTO_HIDE_CONTROLS_DELAY_MS,
  FULLSCREEN_EDGE_THRESHOLD_PX,
  MAX_STALL_AUTO_RELOADS,
  PlayerEpisodesCarouselSheet,
  PlayerTimeline,
  STALL_AUTO_RELOAD_THRESHOLD_MS,
  STALL_BUFFERING_THRESHOLD_MS,
  STALL_INITIAL_LOAD_MANUAL_RELOAD_THRESHOLD_MS,
  STALL_INITIAL_LOAD_RELOAD_THRESHOLD_MS,
  STALL_MANUAL_RELOAD_THRESHOLD_MS,
  STALL_SOFT_KICK_THRESHOLD_MS,
  VideoPlayerView,
  computeTimelineChapters,
  evaluatePlaybackStall,
  findChapterAtTime,
  formatDeltaTime,
  formatTime,
  getAniSkipChapterBadge,
  isPointerAtViewportEdge,
  resolvePlayingChangeState,
  resolveStatusChangeState,
  syncPlayerSnapshot,
} from '@/components/player';
import { RouterProvider, useRouter } from '@/router';
import { computeAniSkipOverlayState, doesEndingCoincideWithEnd } from '@/services/aniskip';
import { AnimeWorldScraper } from '@/services/scraper';
import { AppStorage, desktopStorageAdapter } from '@/services/storage';
import { ThemeProvider } from '@/theme';
import type { AniSkipResult, AniSkipSettings, AnimeDetail } from '@/types';

const MANUAL_SETTINGS: AniSkipSettings = {
  mode: 'manual',
  enableOpening: true,
  enableEnding: true,
  enableRecap: true,
  buttonDuration: 15,
};

const SAMPLE_SKIPS: AniSkipResult[] = [
  {
    skipId: 'op-1',
    skipType: 'op',
    interval: { startTime: 90, endTime: 180 },
    episodeLength: 1420,
  },
  {
    skipId: 'ed-end',
    skipType: 'ed',
    interval: { startTime: 1325, endTime: 1417 },
    episodeLength: 1420,
  },
];

const POST_CREDITS_SKIPS: AniSkipResult[] = [
  {
    skipId: 'recap-1',
    skipType: 'recap',
    interval: { startTime: 10, endTime: 60 },
    episodeLength: 1420,
  },
  {
    skipId: 'op-1',
    skipType: 'op',
    interval: { startTime: 90, endTime: 180 },
    episodeLength: 1420,
  },
  {
    skipId: 'ed-mid',
    skipType: 'ed',
    interval: { startTime: 1260, endTime: 1350 },
    episodeLength: 1420,
  },
];

const MOCK_DETAIL: AnimeDetail = {
  id: 'frieren-beyond',
  title: 'Sousou no Frieren',
  thumbnail: 'https://img.example.com/frieren.jpg',
  synopsis: 'Storia fantasy epica.',
  link: 'https://www.animeworld.so/play/frieren-beyond',
  genres: ['Fantasy', 'Avventura'],
  totalEpisodes: 28,
  status: 'Finito',
  releaseYear: 2023,
  malId: 52991,
  episodes: [
    {
      id: 'ep-1',
      number: 1,
      title: 'La fine del viaggio',
      dataId: 'd-1',
      referer: 'https://www.animeworld.so/play/frieren-beyond/ep-1',
      servers: [
        { id: '9', name: 'AnimeWorld Server', dataId: 'd-1' },
        { id: '6', name: 'Server 2', dataId: 'd-1b' },
      ],
    },
    {
      id: 'ep-2',
      number: 2,
      title: 'Non doveva essere per forza magia',
      dataId: 'd-2',
      referer: 'https://www.animeworld.so/play/frieren-beyond/ep-2',
      servers: [{ id: '9', name: 'AnimeWorld Server', dataId: 'd-2' }],
    },
  ],
  servers: [
    { id: '9', name: 'AnimeWorld Server' },
    { id: '6', name: 'Server 2' },
  ],
};

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <RouterProvider>{ui}</RouterProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  desktopStorageAdapter.resetForTesting();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 4 — AniSkip Overlay State Machine', () => {
  it('replaces SALTA with PROSSIMO on ending coinciding within 5s of end when next episode exists', () => {
    expect(doesEndingCoincideWithEnd(SAMPLE_SKIPS[1], 1420)).toBe(true);

    const stateWithNext = computeAniSkipOverlayState({
      currentTime: 1330,
      episodeDuration: 1420,
      skips: SAMPLE_SKIPS,
      settings: MANUAL_SETTINGS,
      hasNextEpisode: true,
    });
    expect(stateWithNext.primarySkip?.action).toBe('next');
    expect(stateWithNext.separateNext).toBeNull();

    // Last episode (no next) keeps SALTA
    const stateLastEp = computeAniSkipOverlayState({
      currentTime: 1330,
      episodeDuration: 1420,
      skips: SAMPLE_SKIPS,
      settings: MANUAL_SETTINGS,
      hasNextEpisode: false,
    });
    expect(stateLastEp.primarySkip?.action).toBe('skip');
  });

  it('never shows SALTA and PROSSIMO together with post-credits content, and handles auto mode', () => {
    // During ending (before post-credits): shows SALTA
    const duringEnding = computeAniSkipOverlayState({
      currentTime: 1265,
      episodeDuration: 1420,
      skips: POST_CREDITS_SKIPS,
      settings: MANUAL_SETTINGS,
      hasNextEpisode: true,
    });
    expect(duringEnding.primarySkip?.action).toBe('skip');
    expect(duringEnding.separateNext).toBeNull();

    // After ending finishes: shows separate PROSSIMO
    const postEnding = computeAniSkipOverlayState({
      currentTime: 1352,
      episodeDuration: 1420,
      skips: POST_CREDITS_SKIPS,
      settings: MANUAL_SETTINGS,
      hasNextEpisode: true,
    });
    expect(postEnding.primarySkip).toBeNull();
    expect(postEnding.separateNext?.startTime).toBe(1350);

    // Auto mode jumps straight past ending to post-credits, then shows PROSSIMO
    const autoIds = new Set<string>();
    const autoOpening = computeAniSkipOverlayState({
      currentTime: 92,
      episodeDuration: 1420,
      skips: POST_CREDITS_SKIPS,
      settings: { ...MANUAL_SETTINGS, mode: 'auto' },
      hasNextEpisode: true,
      autoSkippedIds: autoIds,
    });
    expect(autoOpening.autoAction?.action).toBe('skip');
    expect(autoOpening.autoAction?.targetTime).toBeCloseTo(180.5);
  });

  it('renders AniSkipButton progress border, fires onTimeout, and invokes onSkip', () => {
    const onSkip = vi.fn();
    const onTimeout = vi.fn();

    const { rerender } = render(
      <ThemeProvider>
        <AniSkipButton
          variant="skip"
          startTime={90}
          endTime={180}
          currentTime={95}
          durationSeconds={10}
          onSkip={onSkip}
          onTimeout={onTimeout}
        />
      </ThemeProvider>
    );

    const btn = screen.getByRole('button', { name: /SALTA INTRO/i });
    expect(btn).toHaveTextContent('SALTA');
    expect(onTimeout).not.toHaveBeenCalled();

    fireEvent.click(btn);
    expect(onSkip).toHaveBeenCalledTimes(1);

    rerender(
      <ThemeProvider>
        <AniSkipButton
          variant="next"
          startTime={1350}
          endTime={1420}
          currentTime={1365}
          durationSeconds={10}
          onSkip={onSkip}
          onTimeout={onTimeout}
        />
      </ThemeProvider>
    );

    expect(screen.getByText('PROSSIMO')).toBeInTheDocument();
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 4 — Timeline Chapters, Formatting & Playback State Machine', () => {
  it('computes contiguous timeline chapters and formats deltas and badges correctly', () => {
    const chapters = computeTimelineChapters(1420, POST_CREDITS_SKIPS, '#E50914');
    expect(chapters.map((c) => c.type)).toEqual([
      'episode',
      'recap',
      'episode',
      'op',
      'episode',
      'ed',
      'post-credits',
    ]);
    expect(chapters[1].playedColor).toBe('#38BDF8');
    expect(chapters[3].playedColor).toBe('#FBBF24');
    expect(chapters[5].playedColor).toBe('#A78BFA');
    expect(chapters[6].playedColor).toBe('#34D399');

    expect(findChapterAtTime(100, chapters)?.label).toBe('[SIGLA INIZIALE]');
    expect(getAniSkipChapterBadge(1380, 1420, POST_CREDITS_SKIPS).label).toBe(
      '[POST-CREDITS]'
    );
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatDeltaTime(125)).toEqual({ text: '+02:05', color: '#4ADE80' });
    expect(formatDeltaTime(-45)).toEqual({ text: '-00:45', color: '#F87171' });

    const onSeek = vi.fn();
    render(
      <PlayerTimeline
        duration={1420}
        currentTime={100}
        primaryColor="#E50914"
        onSeek={onSeek}
        aniSkipResults={POST_CREDITS_SKIPS}
      />
    );
    const slider = screen.getByRole('slider', { name: 'TIMELINE VIDEO' });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onSeek).toHaveBeenCalledWith(110);
  });

  it('shows timeline preview bubble on cursor hover without dragging and hides on leave', () => {
    const { rerender } = render(
      <PlayerTimeline
        duration={1000}
        currentTime={100}
        primaryColor="#E50914"
        onSeek={vi.fn()}
        thumbnail="https://img.example.com/poster.jpg"
        previewVideoUrl="http://127.0.0.1:45678/stream?url=ep1.mp4&token=abc"
        aniSkipResults={POST_CREDITS_SKIPS}
      />
    );

    const slider = screen.getByRole('slider', { name: 'TIMELINE VIDEO' });
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1000,
      bottom: 36,
      width: 1000,
      height: 36,
      toJSON: () => ({}),
    });

    const createPointer = (type: string, clientX: number, clientY: number, pointerId = 1) => {
      const evt = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
      Object.defineProperty(evt, 'pointerId', { value: pointerId });
      return evt;
    };

    expect(screen.queryByTestId('timeline-preview-bubble')).not.toBeInTheDocument();

    // Hover at 50% (500s = 08:20, delta +06:40)
    act(() => {
      slider.dispatchEvent(createPointer('pointerover', 500, 18));
      slider.dispatchEvent(createPointer('pointermove', 500, 18));
    });
    const bubble = screen.getByTestId('timeline-preview-bubble');
    expect(bubble).toBeInTheDocument();
    expect(bubble).toHaveTextContent('08:20');
    expect(bubble).toHaveTextContent('+06:40');
    expect(bubble).toHaveTextContent('[EPISODIO]');
    expect(bubble.querySelector('canvas')).not.toBeNull();
    expect(bubble.querySelector('img')).toHaveAttribute('src', 'https://img.example.com/poster.jpg');

    // Move cursor to 12% (120s = 02:00 inside OP chapter)
    act(() => {
      slider.dispatchEvent(createPointer('pointermove', 120, 18));
    });
    expect(bubble).toHaveTextContent('02:00');
    expect(bubble).toHaveTextContent('[SIGLA INIZIALE]');

    // Broken thumbnail cleanly falls back without broken <img>
    const img = bubble.querySelector('img');
    expect(img).not.toBeNull();
    fireEvent.error(img!);
    expect(bubble.querySelector('img')).toBeNull();

    // Leaving hides preview
    fireEvent.pointerLeave(slider);
    expect(screen.queryByTestId('timeline-preview-bubble')).not.toBeInTheDocument();

    // Release drag outside track hides preview
    act(() => {
      slider.dispatchEvent(createPointer('pointerdown', 300, 18, 1));
    });
    expect(screen.getByTestId('timeline-preview-bubble')).toBeInTheDocument();
    act(() => {
      slider.dispatchEvent(createPointer('pointerup', 300, 200, 1));
    });
    expect(screen.queryByTestId('timeline-preview-bubble')).not.toBeInTheDocument();

    // No bubble when duration is 0
    rerender(
      <PlayerTimeline
        duration={0}
        currentTime={0}
        primaryColor="#E50914"
        onSeek={vi.fn()}
      />
    );
    act(() => {
      slider.dispatchEvent(createPointer('pointermove', 500, 18));
    });
    expect(screen.queryByTestId('timeline-preview-bubble')).not.toBeInTheDocument();
  });

  it('distinguishes external pauses from buffering and escalates stall recovery thresholds', () => {
    const externalPause = resolvePlayingChangeState({
      playing: false,
      status: 'readyToPlay',
      userWantsPlayback: true,
      hasEnded: false,
      isScrubbing: false,
    });
    expect(externalPause).toEqual({
      isPlaying: false,
      isBuffering: false,
      userWantsPlayback: false,
      shouldResetAdvanceTimestamp: false,
    });

    const realBuffering = resolvePlayingChangeState({
      playing: false,
      status: 'loading',
      userWantsPlayback: true,
      hasEnded: false,
      isScrubbing: false,
    });
    expect(realBuffering.isBuffering).toBe(true);

    expect(
      resolveStatusChangeState({
        status: 'readyToPlay',
        hasError: false,
        playerPlaying: false,
        userWantsPlayback: false,
        hasEnded: false,
        isScrubbing: false,
      }).isBuffering
    ).toBe(false);

    expect(
      syncPlayerSnapshot({
        playerPlaying: true,
        playerStatus: 'readyToPlay',
        userWantsPlayback: false,
        hasEnded: false,
        isScrubbing: false,
      }).isPlaying
    ).toBe(true);

    const baseInput = {
      time: 120,
      duration: 1420,
      lastAdvanceTime: 120,
      lastAdvanceTimestamp: 1000,
      userWantsPlayback: true,
      hasEnded: false,
      isScrubbing: false,
      playerPlaying: true,
      playerStatus: 'loading',
      isBuffering: false,
      softKickAttempted: false,
      reloadAttempts: 0,
    };

    const s1 = evaluatePlaybackStall({
      ...baseInput,
      now: 1000 + STALL_BUFFERING_THRESHOLD_MS,
    });
    expect(s1.nextIsBuffering).toBe(true);
    expect(s1.recoveryAction).toBe('none');

    const s2 = evaluatePlaybackStall({
      ...baseInput,
      now: 1000 + STALL_SOFT_KICK_THRESHOLD_MS,
    });
    expect(s2.recoveryAction).toBe('soft_kick');

    const s3 = evaluatePlaybackStall({
      ...baseInput,
      softKickAttempted: true,
      now: 1000 + STALL_MANUAL_RELOAD_THRESHOLD_MS,
    });
    expect(s3.showManualReload).toBe(true);
    expect(s3.recoveryAction).toBe('none');

    const s4 = evaluatePlaybackStall({
      ...baseInput,
      softKickAttempted: true,
      now: 1000 + STALL_AUTO_RELOAD_THRESHOLD_MS,
    });
    expect(s4.recoveryAction).toBe('reload_stream');

    const s5 = evaluatePlaybackStall({
      ...baseInput,
      softKickAttempted: true,
      reloadAttempts: MAX_STALL_AUTO_RELOADS,
      now: 1000 + STALL_AUTO_RELOAD_THRESHOLD_MS,
    });
    expect(s5.recoveryAction).toBe('none');

    // During cold initial load (e.g. AppImage GStreamer init / resume seek),
    // never fire soft_kick and wait for the extended initial load reload window.
    const initSoft = evaluatePlaybackStall({
      ...baseInput,
      isInitialLoad: true,
      now: 1000 + STALL_SOFT_KICK_THRESHOLD_MS + 1000,
    });
    expect(initSoft.recoveryAction).toBe('none');
    expect(initSoft.showManualReload).toBe(false);

    const initManual = evaluatePlaybackStall({
      ...baseInput,
      isInitialLoad: true,
      now: 1000 + STALL_INITIAL_LOAD_MANUAL_RELOAD_THRESHOLD_MS,
    });
    expect(initManual.showManualReload).toBe(true);
    expect(initManual.recoveryAction).toBe('none');

    const initReload = evaluatePlaybackStall({
      ...baseInput,
      isInitialLoad: true,
      now: 1000 + STALL_INITIAL_LOAD_RELOAD_THRESHOLD_MS,
    });
    expect(initReload.recoveryAction).toBe('reload_stream');

    // Active seek must also suppress soft_kick so in-flight Range requests are not aborted.
    const seekingEval = evaluatePlaybackStall({
      ...baseInput,
      isSeeking: true,
      now: 1000 + STALL_AUTO_RELOAD_THRESHOLD_MS,
    });
    expect(seekingEval.recoveryAction).toBe('none');
  });
});

describe('Phase 4 — ServerBottomSheet & VideoPlayerView Desktop Integration', () => {
  it('supports speed, server switch, and external player actions in ServerBottomSheet', () => {
    const onSelectSpeed = vi.fn();
    const onSelectServer = vi.fn();
    const onOpenExternal = vi.fn();

    render(
      <ThemeProvider>
        <ServerBottomSheet
          isVisible={true}
          onClose={vi.fn()}
          servers={[
            { id: '9', name: 'AnimeWorld Server' },
            { id: '6', name: 'Server 2' },
          ]}
          currentServerId="9"
          onSelectServer={onSelectServer}
          currentSpeed={1.0}
          onSelectSpeed={onSelectSpeed}
          onOpenExternalPlayer={onOpenExternal}
          showServerSelection={true}
        />
      </ThemeProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: '1.5X' }));
    expect(onSelectSpeed).toHaveBeenCalledWith(1.5);

    fireEvent.click(screen.getByRole('button', { name: /Server 2/i }));
    expect(onSelectServer).toHaveBeenCalledWith('6');

    fireEvent.click(screen.getByRole('button', { name: 'APRI IN MPV' }));
    expect(onOpenExternal).toHaveBeenCalledWith('mpv');
  });

  it('resolves stream, persists volume, cycles speed, opens sheets, and toggles PiP HUD', async () => {
    AppStorage.setPlayerVolume(80);
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(MOCK_DETAIL);
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep1.mp4',
      format: 'mp4',
      headers: {},
      serverName: 'AnimeWorld Server',
      serverId: '9',
    });

    const onPipChange = vi.fn();
    renderWithProviders(
      <VideoPlayerView
        animeId={MOCK_DETAIL.id}
        episodeId="ep-1"
        episodeNumber={1}
        animeTitle={MOCK_DETAIL.title}
        onPipModeChange={onPipChange}
      />
    );

    await waitFor(() =>
      expect(AnimeWorldScraper.resolveEpisodeVideo).toHaveBeenCalled()
    );

    expect(screen.getByText('Sousou no Frieren')).toBeInTheDocument();
    expect(screen.getByText('EPISODIO 1')).toBeInTheDocument();

    // Volume loaded from AppStorage
    const volSlider = screen.getByLabelText('VOLUME PLAYER') as HTMLInputElement;
    expect(volSlider.value).toBe('80');
    fireEvent.change(volSlider, { target: { value: '65' } });
    expect(AppStorage.getPlayerVolume()).toBe(65);

    // Cycle playback speed 1X -> 1.25X
    const speedBtn = screen.getByRole('button', { name: 'VELOCITÀ 1X' });
    fireEvent.click(speedBtn);
    expect(screen.getByRole('button', { name: 'VELOCITÀ 1.25X' })).toBeInTheDocument();

    // Open Episodes modal & Info modal
    fireEvent.click(screen.getByRole('button', { name: 'LISTA EPISODI' }));
    expect(screen.getByText('EPISODI (2)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'CHIUDI LISTA EPISODI' }));

    fireEvent.click(screen.getByRole('button', { name: 'INFORMAZIONI EPISODIO E ANIME' }));
    expect(screen.getByText('EPISODIO 1/28')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'CHIUDI SCHEDA INFORMAZIONI' }));

    // Toggle PiP mini-player HUD on & off
    fireEvent.click(screen.getByRole('button', { name: 'PICTURE IN PICTURE' }));
    await waitFor(() => expect(onPipChange).toHaveBeenCalledWith(true));
    expect(
      screen.getByRole('button', { name: 'ESPANDI DA PICTURE IN PICTURE' })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'ESPANDI DA PICTURE IN PICTURE' })
    );
    await waitFor(() => expect(onPipChange).toHaveBeenCalledWith(false));
  });

  it('auto-hides player OSD after 875ms even while currentTime advances during playback', async () => {
    expect(AUTO_HIDE_CONTROLS_DELAY_MS).toBe(875);
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(MOCK_DETAIL);
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep1.mp4',
      format: 'mp4',
      headers: {},
      serverName: 'AnimeWorld Server',
      serverId: '9',
    });

    const { container } = renderWithProviders(
      <VideoPlayerView
        animeId={MOCK_DETAIL.id}
        episodeId="ep-1"
        episodeNumber={1}
        animeTitle={MOCK_DETAIL.title}
      />
    );

    await waitFor(() =>
      expect(AnimeWorldScraper.resolveEpisodeVideo).toHaveBeenCalled()
    );
    await waitFor(() =>
      expect(screen.queryByText(/CARICAMENTO STREAM/i)).not.toBeInTheDocument()
    );

    vi.useFakeTimers();
    try {
      const osd = screen.getByTestId('player-osd-layer');
      const video = container.querySelector('video')!;
      Object.defineProperty(video, 'duration', { value: 1200, configurable: true });
      Object.defineProperty(video, 'paused', { value: false, configurable: true });

      // Re-arm the auto-hide timer under fake timers via mouse movement
      act(() => {
        fireEvent.mouseMove(osd.parentElement!);
      });
      expect(osd.className).not.toMatch(/osdHidden/);

      // Simulate timeupdate firing continuously while playing up to 750ms -> still visible
      let t = 1;
      for (let i = 0; i < 3; i += 1) {
        t += 0.25;
        Object.defineProperty(video, 'currentTime', { value: t, configurable: true });
        act(() => {
          fireEvent.timeUpdate(video);
          vi.advanceTimersByTime(250);
        });
      }
      expect(osd.className).not.toMatch(/osdHidden/);

      // Advance past 875ms total -> auto-hidden with normal fade (not instant)
      t += 0.2;
      Object.defineProperty(video, 'currentTime', { value: t, configurable: true });
      act(() => {
        fireEvent.timeUpdate(video);
        vi.advanceTimersByTime(200);
      });
      expect(osd.className).toMatch(/osdHidden/);
      expect(osd.className).not.toMatch(/osdHiddenInstant/);

      // Moving the mouse restores OSD
      act(() => {
        fireEvent.mouseMove(osd.parentElement!);
      });
      expect(osd.className).not.toMatch(/osdHidden/);

      // Hovering footer keeps OSD visible indefinitely
      const footer = osd.querySelector('footer')!;
      act(() => {
        fireEvent.pointerEnter(footer);
        vi.advanceTimersByTime(2000);
      });
      expect(osd.className).not.toMatch(/osdHidden/);

      // Leaving footer re-arms auto-hide (875ms)
      act(() => {
        fireEvent.pointerLeave(footer);
        vi.advanceTimersByTime(950);
      });
      expect(osd.className).toMatch(/osdHidden/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides player OSD instantaneously on mouse leave, entering fullscreen, and fullscreen edges', async () => {
    expect(isPointerAtViewportEdge(0, 400, 1280, 720)).toBe(true);
    expect(
      isPointerAtViewportEdge(640, FULLSCREEN_EDGE_THRESHOLD_PX, 1280, 720)
    ).toBe(true);
    expect(isPointerAtViewportEdge(1278, 360, 1280, 720)).toBe(true);
    expect(isPointerAtViewportEdge(640, 718, 1280, 720)).toBe(true);
    expect(isPointerAtViewportEdge(640, 360, 1280, 720)).toBe(false);

    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(MOCK_DETAIL);
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep1.mp4',
      format: 'mp4',
      headers: {},
      serverName: 'AnimeWorld Server',
      serverId: '9',
    });

    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      value: vi.fn().mockResolvedValue(undefined),
      configurable: true,
    });

    renderWithProviders(
      <VideoPlayerView
        animeId={MOCK_DETAIL.id}
        episodeId="ep-1"
        episodeNumber={1}
        animeTitle={MOCK_DETAIL.title}
      />
    );

    await waitFor(() =>
      expect(screen.queryByText(/CARICAMENTO STREAM/i)).not.toBeInTheDocument()
    );

    const osd = screen.getByTestId('player-osd-layer');
    const root = osd.parentElement!;
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1280,
      bottom: 720,
      width: 1280,
      height: 720,
      toJSON: () => ({}),
    });

    // Leaving player hides OSD instantaneously
    act(() => {
      fireEvent.mouseLeave(root);
    });
    expect(osd.className).toMatch(/osdHidden/);
    expect(osd.className).toMatch(/osdHiddenInstant/);

    // Moving back inside shows OSD
    act(() => {
      fireEvent.mouseMove(root, { clientX: 640, clientY: 360 });
    });
    expect(osd.className).not.toMatch(/osdHidden/);

    // Window mouseout with null relatedTarget (leaving OS window) hides instantaneously
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseout', { relatedTarget: null }));
    });
    expect(osd.className).toMatch(/osdHidden/);
    expect(osd.className).toMatch(/osdHiddenInstant/);

    // Moving back inside shows OSD, window blur hides instantaneously
    act(() => {
      fireEvent.mouseMove(root, { clientX: 640, clientY: 360 });
    });
    expect(osd.className).not.toMatch(/osdHidden/);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(osd.className).toMatch(/osdHidden/);
    expect(osd.className).toMatch(/osdHiddenInstant/);

    // Moving back inside shows OSD before fullscreen check
    act(() => {
      fireEvent.mouseMove(root, { clientX: 640, clientY: 360 });
    });
    expect(osd.className).not.toMatch(/osdHidden/);

    // Entering fullscreen hides OSD instantaneously
    vi.useFakeTimers();
    try {
      const fsBtn = screen.getByRole('button', { name: 'SCHERMO INTERO' });
      await act(async () => {
        fireEvent.click(fsBtn);
        await Promise.resolve();
      });
      expect(osd.className).toMatch(/osdHidden/);
      expect(osd.className).toMatch(/osdHiddenInstant/);

      // Immediate synthetic mousemove right after fullscreen transition is ignored
      act(() => {
        fireEvent.mouseMove(root, { clientX: 640, clientY: 360 });
      });
      expect(osd.className).toMatch(/osdHidden/);

      // After suppression window, moving inside shows OSD
      act(() => {
        vi.advanceTimersByTime(300);
        fireEvent.mouseMove(root, { clientX: 640, clientY: 360 });
      });
      expect(osd.className).not.toMatch(/osdHidden/);

      // Moving to screen edge while fullscreen hides OSD instantaneously
      act(() => {
        fireEvent.mouseMove(root, { clientX: 640, clientY: 2 });
      });
      expect(osd.className).toMatch(/osdHidden/);
      expect(osd.className).toMatch(/osdHiddenInstant/);

      act(() => {
        fireEvent.mouseMove(root, { clientX: 400, clientY: 300 });
      });
      expect(osd.className).not.toMatch(/osdHidden/);

      act(() => {
        fireEvent.mouseMove(root, { clientX: 1276, clientY: 300 });
      });
      expect(osd.className).toMatch(/osdHidden/);
      expect(osd.className).toMatch(/osdHiddenInstant/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides server selector inside player options and navigates to series details from header button', async () => {
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(MOCK_DETAIL);
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep1.mp4',
      format: 'mp4',
      headers: {},
      serverName: 'AnimeWorld Server',
      serverId: '9',
    });

    const RouteProbe: React.FC = () => {
      const { currentRoute } = useRouter();
      const returnEp =
        currentRoute.name === 'anime'
          ? currentRoute.returnToPlayer?.episodeNumber ?? ''
          : '';
      return (
        <div data-testid="route-probe">
          {currentRoute.name}:
          {currentRoute.name === 'anime' ? currentRoute.animeId : ''}:
          {returnEp}
        </div>
      );
    };

    renderWithProviders(
      <>
        <RouteProbe />
        <VideoPlayerView
          animeId={MOCK_DETAIL.id}
          episodeId="ep-1"
          episodeNumber={1}
          animeTitle={MOCK_DETAIL.title}
        />
      </>
    );

    await waitFor(() =>
      expect(AnimeWorldScraper.resolveEpisodeVideo).toHaveBeenCalled()
    );

    // Server selector must NOT appear in playback options
    fireEvent.click(
      screen.getByRole('button', { name: 'OPZIONI RIPRODUZIONE E VELOCITÀ' })
    );
    expect(screen.getByText('OPZIONI DI RIPRODUZIONE')).toBeInTheDocument();
    expect(screen.queryByText(/SERVER VIDEO/i)).not.toBeInTheDocument();
    expect(screen.queryByText('AnimeWorld Server')).not.toBeInTheDocument();
    expect(screen.queryByText('Server 2')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'CHIUDI OPZIONI RIPRODUZIONE' })
    );

    // Clicking DETTAGLI navigates to the series detail route preserving returnToPlayer
    fireEvent.click(
      screen.getByRole('button', { name: 'VAI ALLA SCHEDA DETTAGLI SERIE' })
    );
    expect(screen.getByTestId('route-probe')).toHaveTextContent(
      `anime:${MOCK_DETAIL.id}:1`
    );
  });

  it('paginates PlayerEpisodesCarouselSheet into batches and opens on the current episode batch', () => {
    const manyEpisodes = Array.from({ length: 60 }, (_, idx) => ({
      id: `ep-${idx + 1}`,
      number: idx + 1,
      title: `Episodio ${idx + 1}`,
    }));

    const onSelectEpisode = vi.fn();
    render(
      <ThemeProvider>
        <PlayerEpisodesCarouselSheet
          isVisible={true}
          onClose={vi.fn()}
          episodes={manyEpisodes}
          currentEpisodeNumber={32}
          animeId="long-series"
          onSelectEpisode={onSelectEpisode}
        />
      </ThemeProvider>
    );

    expect(screen.getByText('EPISODI (60)')).toBeInTheDocument();
    expect(screen.getByTestId('player-episodes-batch-bar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1-25' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '26-50' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: '51-60' })).toBeInTheDocument();

    // Only episodes in batch 26-50 should be rendered
    expect(screen.queryByText('EP. 1')).not.toBeInTheDocument();
    expect(screen.getByText('EP. 32')).toBeInTheDocument();
    expect(screen.queryByText('EP. 55')).not.toBeInTheDocument();

    // Step to next batch (51-60) via arrow button
    fireEvent.click(
      screen.getByRole('button', { name: 'PAGINA EPISODI SUCCESSIVA' })
    );
    expect(screen.getByText('EP. 55')).toBeInTheDocument();
    expect(screen.queryByText('EP. 32')).not.toBeInTheDocument();

    // Select batch 1-25 directly and click episode 3
    fireEvent.click(screen.getByRole('button', { name: '1-25' }));
    fireEvent.click(screen.getByText('EP. 3'));
    expect(onSelectEpisode).toHaveBeenCalledWith(
      expect.objectContaining({ number: 3 })
    );
  });

  it('resolves stream immediately via episodeDataId without blocking on getAnimeDetail and defers preview <video>', async () => {
    let resolveDetail!: (value: typeof MOCK_DETAIL) => void;
    const pendingDetailPromise = new Promise<typeof MOCK_DETAIL>((resolve) => {
      resolveDetail = resolve;
    });
    const detailSpy = vi
      .spyOn(AnimeWorldScraper, 'getAnimeDetail')
      .mockReturnValue(pendingDetailPromise);
    const videoSpy = vi
      .spyOn(AnimeWorldScraper, 'resolveEpisodeVideo')
      .mockResolvedValue({
        url: 'https://cdn.example.com/ep1.mp4',
        format: 'mp4',
        headers: {},
        serverName: 'AnimeWorld Server',
        serverId: '9',
      });

    const { container } = renderWithProviders(
      <VideoPlayerView
        animeId={MOCK_DETAIL.id}
        episodeId="ep-1"
        episodeNumber={1}
        animeTitle={MOCK_DETAIL.title}
        episodeDataId="fast-data-123"
        serverId="9"
        thumbnail="https://img.example.com/frieren.jpg"
      />
    );

    // Stream resolves while getAnimeDetail is still pending
    await waitFor(() =>
      expect(videoSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'ep-1',
          number: 1,
          dataId: 'fast-data-123',
        }),
        '9'
      )
    );
    await waitFor(() =>
      expect(screen.queryByText(/CARICAMENTO STREAM/i)).not.toBeInTheDocument()
    );

    // Only the main <video> is mounted; hidden preview <video> must not compete on startup
    expect(container.querySelectorAll('video').length).toBe(1);

    // Background detail fetch finishes cleanly and unlocks episodes list
    expect(detailSpy).toHaveBeenCalledWith(MOCK_DETAIL.id);
    await act(async () => {
      resolveDetail(MOCK_DETAIL);
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'LISTA EPISODI' })).toBeInTheDocument()
    );
  });

  it('falls back to getAnimeDetail when fast-path episodeDataId fails to resolve a stream', async () => {
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(MOCK_DETAIL);
    const videoSpy = vi
      .spyOn(AnimeWorldScraper, 'resolveEpisodeVideo')
      .mockImplementation(async (ep) => {
        if (ep.dataId === 'stale-data-id') return null;
        return {
          url: 'https://cdn.example.com/ep1-fresh.mp4',
          format: 'mp4',
          headers: {},
          serverName: 'AnimeWorld Server',
          serverId: '9',
        };
      });

    renderWithProviders(
      <VideoPlayerView
        animeId={MOCK_DETAIL.id}
        episodeId="ep-1"
        episodeNumber={1}
        animeTitle={MOCK_DETAIL.title}
        episodeDataId="stale-data-id"
        serverId="9"
      />
    );

    await waitFor(() => expect(videoSpy).toHaveBeenCalledTimes(2));
    expect(videoSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ dataId: 'stale-data-id' }),
      '9'
    );
    expect(videoSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: 'ep-1', dataId: MOCK_DETAIL.episodes[0].dataId }),
      '9'
    );
    await waitFor(() =>
      expect(screen.queryByText(/CARICAMENTO STREAM/i)).not.toBeInTheDocument()
    );
  });

  it('defers MP4 play() until loadedmetadata seeks on resume and avoids getAnimeDetail contention during fast-path', async () => {
    AppStorage.saveWatchProgress({
      animeId: MOCK_DETAIL.id,
      animeTitle: MOCK_DETAIL.title,
      episodeId: 'ep-1',
      episodeNumber: 1,
      currentTime: 320,
      duration: 1400,
      dataId: 'fast-data-resume',
      serverId: '9',
    });

    let resolveVideo!: (val: {
      url: string;
      format: 'mp4';
      headers: Record<string, string>;
      serverName: string;
      serverId: string;
    }) => void;
    const videoPromise = new Promise<{
      url: string;
      format: 'mp4';
      headers: Record<string, string>;
      serverName: string;
      serverId: string;
    }>((resolve) => {
      resolveVideo = resolve;
    });

    const detailSpy = vi
      .spyOn(AnimeWorldScraper, 'getAnimeDetail')
      .mockResolvedValue(MOCK_DETAIL);
    const videoSpy = vi
      .spyOn(AnimeWorldScraper, 'resolveEpisodeVideo')
      .mockReturnValue(videoPromise);
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());

    const { container } = renderWithProviders(
      <VideoPlayerView
        animeId={MOCK_DETAIL.id}
        episodeId="ep-1"
        episodeNumber={1}
        animeTitle={MOCK_DETAIL.title}
        episodeDataId="fast-data-resume"
        serverId="9"
      />
    );

    // While resolveEpisodeVideo is still in flight, getAnimeDetail must not contend with cold cookies/TLS
    await waitFor(() => expect(videoSpy).toHaveBeenCalledTimes(1));
    expect(detailSpy).not.toHaveBeenCalled();

    await act(async () => {
      resolveVideo({
        url: 'https://cdn.example.com/ep1.mp4',
        format: 'mp4',
        headers: {},
        serverName: 'AnimeWorld Server',
        serverId: '9',
      });
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(screen.queryByText(/CARICAMENTO STREAM/i)).not.toBeInTheDocument()
    );
    await waitFor(() => expect(detailSpy).toHaveBeenCalledWith(MOCK_DETAIL.id));

    // Must not start decoding at 0:00 before loadedmetadata seeks to 320s
    expect(playSpy).not.toHaveBeenCalled();

    const video = container.querySelector('video')!;
    let currentTimeVal = 0;
    Object.defineProperty(video, 'duration', { value: 1400, configurable: true });
    Object.defineProperty(video, 'currentTime', {
      get: () => currentTimeVal,
      set: (v: number) => {
        currentTimeVal = v;
      },
      configurable: true,
    });

    act(() => {
      fireEvent.loadedMetadata(video);
    });
    expect(currentTimeVal).toBe(320);
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it('does not invoke native PiP or fullscreen reset commands on unmount when neither mode was activated', async () => {
    const playerMod = await import('@/services/player');
    const pipSpy = vi.spyOn(playerMod, 'setDesktopPipWindow').mockResolvedValue(false);
    const fsSpy = vi.spyOn(playerMod, 'setDesktopFullscreen').mockResolvedValue(false);

    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(MOCK_DETAIL);
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep1.mp4',
      format: 'mp4',
      headers: {},
      serverName: 'AnimeWorld Server',
      serverId: '9',
    });

    const { unmount } = renderWithProviders(
      <VideoPlayerView
        animeId={MOCK_DETAIL.id}
        episodeId="ep-1"
        episodeNumber={1}
        animeTitle={MOCK_DETAIL.title}
        episodeDataId="fast-data-1"
      />
    );

    await waitFor(() =>
      expect(screen.queryByText(/CARICAMENTO STREAM/i)).not.toBeInTheDocument()
    );

    unmount();
    expect(pipSpy).not.toHaveBeenCalled();
    expect(fsSpy).not.toHaveBeenCalled();
  });
});
