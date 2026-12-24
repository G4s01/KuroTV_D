import React from 'react';
import { ArrowUp, Calendar, Clock, CloudDownload, Heart, Home, LogIn, Settings } from 'lucide-react';
import malIconUrl from '@/assets/icons/myanimelist.svg';
import type { PrimaryTab } from '@/router';
import styles from './TabletNavigationRail.module.css';

export interface RailSyncStatus {
  isConnected: boolean;
  profileId?: string;
  profileName?: string;
  isPaused?: boolean;
  hasWarning?: boolean;
}

export interface TabletNavigationRailProps {
  activeTab: PrimaryTab;
  isExploreActive?: boolean;
  isMalActive?: boolean;
  isDownloadsActive?: boolean;
  activeDownloadsCount?: number;
  isHistoryEnabled: boolean;
  syncStatus: RailSyncStatus;
  isMalConnected?: boolean;
  hasPendingUpdate?: boolean;
  onSelectTab: (tab: PrimaryTab) => void;
  onProfilePress: () => void;
  onExplorePress?: () => void;
  onMalPress: () => void;
  onDownloadsPress?: () => void;
}

export const TabletNavigationRail: React.FC<TabletNavigationRailProps> = React.memo(
  function TabletNavigationRail({
    activeTab,
    isExploreActive = false,
    isMalActive = false,
    isDownloadsActive = false,
    activeDownloadsCount = 0,
    isHistoryEnabled,
    syncStatus,
    isMalConnected = false,
    hasPendingUpdate = false,
    onSelectTab,
    onProfilePress,
    onExplorePress,
    onMalPress,
    onDownloadsPress,
  }) {
    const activeProfileName = syncStatus.profileName?.trim();
    const profileInitial = activeProfileName ? activeProfileName.charAt(0).toUpperCase() : null;
    const hasProfile = Boolean(syncStatus.isConnected && (profileInitial || syncStatus.profileId));
    const displayInitial = profileInitial || 'P';
    const isWarning = Boolean(syncStatus.isPaused || syncStatus.hasWarning);
    const dotColor = isWarning ? 'var(--kuro-warning)' : 'var(--kuro-success)';
    const isPrimaryTabVisible = !isMalActive && !isExploreActive && !isDownloadsActive;

    return (
      <aside className={styles.rail} aria-label="BARRA DI NAVIGAZIONE PRINCIPALE">
        {/* Top Section: Quick Profile Selector */}
        <div className={styles.topSection}>
          <button
            type="button"
            className={`${styles.profileBtn} ${hasProfile ? styles.profileBtnConnected : ''}`}
            onClick={onProfilePress}
            title={
              hasProfile
                ? `PROFILO: ${activeProfileName || 'PRINCIPALE'}`
                : 'ACCEDI / COLLEGA KUROSYNC'
            }
            aria-label={
              hasProfile
                ? `PROFILO: ${activeProfileName || 'PRINCIPALE'}`
                : 'ACCEDI / COLLEGA KUROSYNC'
            }
          >
            {hasProfile ? (
              <>
                <span className={styles.profileInitial}>{displayInitial}</span>
                <span
                  className={styles.statusDot}
                  style={{ backgroundColor: dotColor }}
                  aria-hidden="true"
                />
              </>
            ) : (
              <LogIn size={20} color="var(--kuro-text-muted)" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Center Section: Tab Navigation */}
        <nav className={styles.navList} aria-label="SEZIONI PRINCIPALI">
          <button
            type="button"
            className={`${styles.navItem} ${isPrimaryTabVisible && activeTab === 'home' ? styles.navItemActive : ''}`}
            onClick={() => onSelectTab('home')}
            title="HOME"
            aria-label="HOME"
            aria-current={isPrimaryTabVisible && activeTab === 'home' ? 'page' : undefined}
          >
            <Home size={22} aria-hidden="true" />
          </button>

          {onExplorePress && (
            <button
              type="button"
              className={`${styles.navItem} ${isExploreActive ? styles.navItemActive : ''}`}
              onClick={onExplorePress}
              title="PALINSESTO SETTIMANALE"
              aria-label="PALINSESTO SETTIMANALE"
              aria-current={isExploreActive ? 'page' : undefined}
            >
              <Calendar size={22} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            className={`${styles.navItem} ${isMalActive ? styles.navItemActive : ''}`}
            onClick={onMalPress}
            title={isMalConnected ? 'MYANIMELIST (CONNESSO)' : 'MYANIMELIST'}
            aria-label={
              isMalConnected ? 'APRI LISTE MYANIMELIST (CONNESSO)' : 'APRI MYANIMELIST'
            }
            aria-current={isMalActive ? 'page' : undefined}
          >
            <span className={styles.malWrapper}>
              <img
                src={malIconUrl}
                alt=""
                className={styles.malIcon}
                aria-hidden="true"
              />
              {isMalConnected && <span className={styles.malDot} aria-hidden="true" />}
            </span>
          </button>

          <button
            type="button"
            className={`${styles.navItem} ${isPrimaryTabVisible && activeTab === 'favorites' ? styles.navItemActive : ''}`}
            onClick={() => onSelectTab('favorites')}
            title="PREFERITI"
            aria-label="PREFERITI"
            aria-current={isPrimaryTabVisible && activeTab === 'favorites' ? 'page' : undefined}
          >
            <Heart size={22} aria-hidden="true" />
          </button>

          {isHistoryEnabled && (
            <button
              type="button"
              className={`${styles.navItem} ${isPrimaryTabVisible && activeTab === 'history' ? styles.navItemActive : ''}`}
              onClick={() => onSelectTab('history')}
              title="CRONOLOGIA"
              aria-label="CRONOLOGIA"
              aria-current={isPrimaryTabVisible && activeTab === 'history' ? 'page' : undefined}
            >
              <Clock size={22} aria-hidden="true" />
            </button>
          )}

          {onDownloadsPress && (
            <button
              type="button"
              className={`${styles.navItem} ${isDownloadsActive ? styles.navItemActive : ''}`}
              onClick={onDownloadsPress}
              title={activeDownloadsCount > 0 ? `SCARICATI (${activeDownloadsCount} IN CORSO)` : 'SCARICATI'}
              aria-label={activeDownloadsCount > 0 ? `SCARICATI (${activeDownloadsCount} IN CORSO)` : 'SCARICATI'}
              aria-current={isDownloadsActive ? 'page' : undefined}
            >
              <CloudDownload size={22} aria-hidden="true" />
              {activeDownloadsCount > 0 && (
                <span className={styles.downloadBadge} aria-hidden="true">
                  {activeDownloadsCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            className={`${styles.navItem} ${isPrimaryTabVisible && activeTab === 'settings' ? styles.navItemActive : ''}`}
            onClick={() => onSelectTab('settings')}
            title={hasPendingUpdate ? 'IMPOSTAZIONI (AGGIORNAMENTO DISPONIBILE)' : 'IMPOSTAZIONI'}
            aria-label={
              hasPendingUpdate ? 'IMPOSTAZIONI - AGGIORNAMENTO DISPONIBILE' : 'IMPOSTAZIONI'
            }
            aria-current={isPrimaryTabVisible && activeTab === 'settings' ? 'page' : undefined}
          >
            <Settings size={22} aria-hidden="true" />
            {hasPendingUpdate && (
              <span className={styles.updateBadge} aria-hidden="true">
                <ArrowUp size={10} strokeWidth={3} />
              </span>
            )}
          </button>
        </nav>

        <div className={styles.bottomSpacer} />
      </aside>
    );
  }
);
