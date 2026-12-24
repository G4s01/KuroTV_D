export type PrimaryTab = 'home' | 'favorites' | 'history' | 'settings';

export type SettingsSubpage =
  | 'appearance'
  | 'playback'
  | 'sync'
  | 'devices'
  | 'downloads'
  | 'source'
  | 'history'
  | 'about';

export type AppRoute =
  | { name: 'home' }
  | { name: 'favorites' }
  | { name: 'history' }
  | { name: 'settings' }
  | { name: 'settings-subpage'; subpage: SettingsSubpage }
  | { name: 'explore' }
  | { name: 'downloads' }
  | { name: 'mal' }
  | {
      name: 'anime';
      animeId: string;
      title?: string;
      autoPlayEpisode?: string;
      returnToPlayer?: {
        episodeId: string;
        episodeNumber: number;
        episodeDataId?: string;
        serverId?: string;
        thumbnail?: string;
        totalEpisodes?: number | string;
        localUri?: string;
      };
    }
  | {
      name: 'player';
      animeId: string;
      episodeId: string;
      episodeNumber: number;
      animeTitle?: string;
      episodeDataId?: string;
      serverId?: string;
      thumbnail?: string;
      totalEpisodes?: number | string;
      localUri?: string;
    };

export function isPrimaryTabRoute(route: AppRoute): route is { name: PrimaryTab } {
  return (
    route.name === 'home' ||
    route.name === 'favorites' ||
    route.name === 'history' ||
    route.name === 'settings'
  );
}
