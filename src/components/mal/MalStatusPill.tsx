import React from 'react';
import { ChevronRight, Edit3 } from 'lucide-react';
import malSvg from '@/assets/icons/myanimelist.svg';
import { useRouter } from '@/router';
import {
  MalAuthService,
  MalClient,
  addMalDataListener,
  findEntryInMalListCache,
  type MalAnimeListEntry,
} from '@/services/mal';
import { useTheme } from '@/theme';
import type { AnimeDetail } from '@/types';
import { MalEntrySheet } from './MalEntrySheet';
import styles from './mal.module.css';

export interface MalStatusPillProps {
  anime: AnimeDetail;
}

function formatStatusLabel(entry: MalAnimeListEntry | null): string {
  if (!entry) return 'MAL: AGGIUNGI A LISTA';
  const totalStr = entry.numEpisodes > 0 ? `/${entry.numEpisodes}` : '/?';
  if (entry.status === 'plan_to_watch') return 'MAL: DA GUARDARE';
  if (entry.status === 'completed') {
    return entry.score > 0 ? `MAL: COMPLETATO • ★ ${entry.score}` : 'MAL: COMPLETATO';
  }
  if (entry.status === 'watching') {
    return `MAL: IN CORSO • EP. ${entry.watchedEpisodes}${totalStr}`;
  }
  if (entry.status === 'on_hold') {
    return `MAL: IN PAUSA • EP. ${entry.watchedEpisodes}${totalStr}`;
  }
  return `MAL: ABBANDONATO • EP. ${entry.watchedEpisodes}${totalStr}`;
}

export const MalStatusPill: React.FC<MalStatusPillProps> = React.memo(
  function MalStatusPill({ anime }) {
    const { theme } = useTheme();
    const { navigate } = useRouter();
    const malId = anime?.malId;

    const [isConnected, setIsConnected] = React.useState(() =>
      MalAuthService.isConnected()
    );
    const [entry, setEntry] = React.useState<MalAnimeListEntry | null>(() =>
      malId && malId > 0 ? findEntryInMalListCache(malId) : null
    );
    const [isSheetVisible, setIsSheetVisible] = React.useState(false);

    React.useEffect(() => {
      const syncLocalState = () => {
        const connected = MalAuthService.isConnected();
        setIsConnected(connected);
        if (connected && malId && malId > 0) {
          setEntry(findEntryInMalListCache(malId));
        } else {
          setEntry(null);
        }
      };
      syncLocalState();
      return addMalDataListener(syncLocalState);
    }, [malId]);

    React.useEffect(() => {
      if (!isConnected || !malId || malId <= 0) return;
      let cancelled = false;
      MalClient.getAnimeUserStatus(malId)
        .then((res) => {
          if (!cancelled) setEntry(res.listEntry);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [isConnected, malId]);

    if (typeof malId !== 'number' || !Number.isFinite(malId) || malId <= 0) {
      return null;
    }

    const label = isConnected ? formatStatusLabel(entry) : 'MAL: COLLEGA ACCOUNT';

    return (
      <>
        <button
          type="button"
          className={styles.malPillBtn}
          style={{
            borderColor: entry ? theme.colors.primary : undefined,
            color: entry ? theme.colors.primary : undefined,
          }}
          onClick={() => {
            if (!isConnected) {
              navigate({ name: 'mal' });
            } else {
              setIsSheetVisible(true);
            }
          }}
          aria-label={label}
          data-testid="mal-status-pill"
        >
          <span className={styles.malPillLeft}>
            <img src={malSvg} alt="" className={styles.headerLogo} aria-hidden="true" />
            <span className={styles.malPillText}>{label}</span>
          </span>
          {isConnected ? <Edit3 size={15} /> : <ChevronRight size={15} />}
        </button>

        <MalEntrySheet
          isVisible={isSheetVisible}
          malId={malId}
          animeId={anime.id}
          animeTitle={anime.title}
          totalEpisodesHint={anime.totalEpisodes}
          thumbnail={anime.image || anime.thumbnail}
          initialEntry={entry}
          onClose={() => setIsSheetVisible(false)}
          onUpdated={(next) => setEntry(next)}
        />
      </>
    );
  }
);
