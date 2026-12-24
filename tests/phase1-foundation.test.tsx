import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { App } from '@/App';
import { ConfirmModal } from '@/components/ConfirmModal';
import { StepSlider, type StepItem } from '@/components/StepSlider';
import { TabletNavigationRail } from '@/components/TabletNavigationRail';
import { CURRENT_CHANGELOG } from '@/constants/changelog';
import { computeResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { desktopStorageAdapter } from '@/services/storage/storage-adapter';
import {
  ThemeProvider,
  getContrastTextColor,
  resolveTheme,
  useTheme,
} from '@/theme';

beforeEach(() => {
  localStorage.clear();
  desktopStorageAdapter.resetForTesting();
});

describe('Phase 1 — OLED Theme & YIQ Contrast', () => {
  it('uses pure #000000 background across all dark themes and computes YIQ contrast properly', () => {
    const families = ['oled', 'pikachu', 'orchid', 'rainbow', 'custom'] as const;
    for (const family of families) {
      const dark = resolveTheme(family, 'dark', '#73FEC8');
      expect(dark.colors.background).toBe('#000000');
    }

    // Bright primaries require #000000 text, dark primaries require #FFFFFF text
    expect(getContrastTextColor('#FAD61D')).toBe('#000000');
    expect(getContrastTextColor('#73FEC8')).toBe('#000000');
    expect(getContrastTextColor('#E50914')).toBe('#FFFFFF');
    expect(getContrastTextColor('#2E51A2')).toBe('#FFFFFF');
  });

  it('toggles Dark OLED <-> Light High-Contrast when clicking active theme family', () => {
    const Probe: React.FC = () => {
      const { family, mode, theme, selectThemeFamily } = useTheme();
      return (
        <div>
          <span data-testid="state">{`${family}:${mode}:${theme.colors.background}`}</span>
          <button type="button" onClick={() => selectThemeFamily('pikachu')}>
            PIKACHU
          </button>
        </div>
      );
    };

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );

    expect(screen.getByTestId('state')).toHaveTextContent('oled:dark:#000000');
    fireEvent.click(screen.getByText('PIKACHU'));
    expect(screen.getByTestId('state')).toHaveTextContent('pikachu:dark:#000000');
    fireEvent.click(screen.getByText('PIKACHU'));
    expect(screen.getByTestId('state')).toHaveTextContent('pikachu:light:#FFFFFF');
  });
});

describe('Phase 1 — Responsive Desktop Layout', () => {
  it('enables Master-Detail >= 900px and adapts grid columns cleanly', () => {
    const wide = computeResponsiveLayout(1440, 900);
    expect(wide.railWidth).toBe(76);
    expect(wide.isMasterDetail).toBe(true);
    expect(wide.leftMasterWidth).toBeGreaterThanOrEqual(340);
    expect(wide.leftMasterWidth).toBeLessThanOrEqual(420);
    expect(wide.numColumns).toBeGreaterThanOrEqual(5);

    const narrow = computeResponsiveLayout(820, 720);
    expect(narrow.isMasterDetail).toBe(false);
    expect(narrow.numColumns).toBeGreaterThanOrEqual(3);
  });
});

describe('Phase 1 — Core UI Primitives', () => {
  it('renders TabletNavigationRail in expected order and respects dynamic History visibility', () => {
    const onSelectTab = vi.fn();
    const onExplorePress = vi.fn();
    const onDownloadsPress = vi.fn();
    const { rerender } = render(
      <TabletNavigationRail
        activeTab="home"
        activeDownloadsCount={2}
        isHistoryEnabled={true}
        syncStatus={{ isConnected: true, profileName: 'Kuro' }}
        isMalConnected={true}
        hasPendingUpdate={true}
        onSelectTab={onSelectTab}
        onProfilePress={vi.fn()}
        onExplorePress={onExplorePress}
        onMalPress={vi.fn()}
        onDownloadsPress={onDownloadsPress}
      />
    );

    expect(screen.getByText('K')).toBeInTheDocument();
    expect(screen.getByLabelText('CRONOLOGIA')).toBeInTheDocument();
    expect(screen.getByLabelText('APRI LISTE MYANIMELIST (CONNESSO)')).toBeInTheDocument();

    const navButtons = screen.getByLabelText('SEZIONI PRINCIPALI').querySelectorAll('button');
    expect(Array.from(navButtons).map((b) => b.getAttribute('aria-label'))).toEqual([
      'HOME',
      'PALINSESTO SETTIMANALE',
      'APRI LISTE MYANIMELIST (CONNESSO)',
      'PREFERITI',
      'CRONOLOGIA',
      'SCARICATI (2 IN CORSO)',
      'IMPOSTAZIONI - AGGIORNAMENTO DISPONIBILE',
    ]);

    fireEvent.click(screen.getByLabelText('PALINSESTO SETTIMANALE'));
    expect(onExplorePress).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText('PREFERITI'));
    expect(onSelectTab).toHaveBeenCalledWith('favorites');

    fireEvent.click(screen.getByLabelText('SCARICATI (2 IN CORSO)'));
    expect(onDownloadsPress).toHaveBeenCalledTimes(1);

    rerender(
      <TabletNavigationRail
        activeTab="home"
        isHistoryEnabled={false}
        syncStatus={{ isConnected: false }}
        isMalConnected={false}
        onSelectTab={onSelectTab}
        onProfilePress={vi.fn()}
        onExplorePress={onExplorePress}
        onMalPress={vi.fn()}
        onDownloadsPress={onDownloadsPress}
      />
    );

    expect(screen.queryByLabelText('CRONOLOGIA')).not.toBeInTheDocument();
    const rerenderedNavButtons = screen.getByLabelText('SEZIONI PRINCIPALI').querySelectorAll('button');
    expect(Array.from(rerenderedNavButtons).map((b) => b.getAttribute('aria-label'))).toEqual([
      'HOME',
      'PALINSESTO SETTIMANALE',
      'APRI MYANIMELIST',
      'PREFERITI',
      'SCARICATI',
      'IMPOSTAZIONI',
    ]);
  });

  it('supports ConfirmModal open, confirm, and cancel via native <dialog>', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ThemeProvider>
        <ConfirmModal
          visible={true}
          title="ELIMINA PREFERITO"
          message="CONFERMI LA RIMOZIONE?"
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </ThemeProvider>
    );

    expect(screen.getByText('ELIMINA PREFERITO')).toBeInTheDocument();
    fireEvent.click(screen.getByText('ANNULLA'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('CONFERMA'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('updates discrete values in StepSlider via button click and range input', () => {
    const steps: StepItem<string>[] = [
      { label: 'OFF', value: 'off', description: 'DISATTIVATO' },
      { label: 'MANUALE', value: 'manual', description: 'PULSANTE VISIBILE' },
      { label: 'AUTO', value: 'auto', description: 'SALTO AUTOMATICO' },
    ];
    const onChange = vi.fn();

    render(
      <ThemeProvider>
        <StepSlider
          steps={steps}
          value="off"
          onChange={onChange}
          accessibilityLabelPrefix="ANISKIP"
        />
      </ThemeProvider>
    );

    expect(screen.getByText('DISATTIVATO')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ANISKIP AUTO' }));
    expect(onChange).toHaveBeenCalledWith('auto');

    const slider = screen.getByRole('slider', { name: 'ANISKIP' });
    fireEvent.change(slider, { target: { value: '1' } });
    expect(onChange).toHaveBeenCalledWith('manual');
  });

  it('preserves Home search draft when navigating to Explore and returning back', async () => {
    render(<App />);
    await waitFor(() =>
      expect(screen.getByText(`V${CURRENT_CHANGELOG.version}`)).toBeInTheDocument()
    );

    const searchInput = screen.getByLabelText('CERCA ANIME') as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'Frieren' } });
    expect(searchInput.value).toBe('Frieren');

    fireEvent.click(screen.getByLabelText('PALINSESTO SETTIMANALE'));
    expect(screen.getByText('PALINSESTO SETTIMANALE')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('TORNA INDIETRO'));
    expect((screen.getByLabelText('CERCA ANIME') as HTMLInputElement).value).toBe('Frieren');
  });
});
