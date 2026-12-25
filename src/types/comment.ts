export type CommentScope = 'anime' | 'episode';

export type CommentSortOrder = 'newest' | 'oldest';

export type CommentSegment =
  | { type: 'text'; text: string }
  | { type: 'mention'; username: string; userId?: string; profileUrl?: string };

export interface AnimeComment {
  id: string;
  authorId?: string;
  authorName: string;
  authorProfileUrl?: string;
  avatarUrl?: string;
  isSupporter?: boolean;
  supporterLabel?: string;
  dateText: string;
  timestampMs?: number;
  contentText: string;
  segments: CommentSegment[];
}

export interface AnimeCommentInfo {
  token: string;
  commentId: string;
  referer: string;
}

export interface FetchCommentsParams {
  commentInfo: AnimeCommentInfo;
  scope: CommentScope;
  episodeCommentId?: string;
  signal?: AbortSignal;
}
