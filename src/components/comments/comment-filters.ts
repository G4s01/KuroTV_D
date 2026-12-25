import type { AnimeComment, CommentSortOrder } from '@/types';

export interface CommentAuthorFilter {
  name: string;
  id?: string;
}

export interface CommentAuthorOption {
  key: string;
  name: string;
  id?: string;
  count: number;
}

export interface CommentFilterOptions {
  searchQuery?: string;
  authorFilter?: CommentAuthorFilter | null;
  sortOrder?: CommentSortOrder;
}

export interface HighlightPart {
  text: string;
  isMatch: boolean;
}

export function normalizeAuthorName(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function extractCommentAuthors(
  comments: readonly AnimeComment[]
): CommentAuthorOption[] {
  const byKey = new Map<string, CommentAuthorOption>();

  for (const comment of comments) {
    const cleanName = comment.authorName.trim();
    const normName = normalizeAuthorName(cleanName);
    const key = comment.authorId ? `id:${comment.authorId}` : `name:${normName}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      byKey.set(key, {
        key,
        name: cleanName,
        id: comment.authorId,
        count: 1,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.name.localeCompare(b.name, 'it', { sensitivity: 'base' });
  });
}

export function matchesAuthorFilter(
  comment: AnimeComment,
  filter: CommentAuthorFilter
): boolean {
  if (filter.id && comment.authorId && filter.id === comment.authorId) {
    return true;
  }
  const targetName = normalizeAuthorName(filter.name);
  if (!targetName) return true;
  return normalizeAuthorName(comment.authorName) === targetName;
}

export function filterAndSortComments(
  comments: readonly AnimeComment[],
  options: CommentFilterOptions
): AnimeComment[] {
  const normQuery = (options.searchQuery || '').trim().toLowerCase();
  const authorFilter = options.authorFilter ?? null;
  const sortOrder: CommentSortOrder = options.sortOrder || 'newest';

  const filtered = comments
    .map((comment, index) => ({ comment, index }))
    .filter(({ comment }) => {
      if (authorFilter && !matchesAuthorFilter(comment, authorFilter)) {
        return false;
      }
      if (normQuery) {
        const hayText = comment.contentText.toLowerCase();
        const hayAuthor = comment.authorName.toLowerCase();
        if (!hayText.includes(normQuery) && !hayAuthor.includes(normQuery)) {
          return false;
        }
      }
      return true;
    });

  filtered.sort((a, b) => {
    const aTs = a.comment.timestampMs;
    const bTs = b.comment.timestampMs;

    if (typeof aTs === 'number' && typeof bTs === 'number' && aTs !== bTs) {
      return sortOrder === 'oldest' ? aTs - bTs : bTs - aTs;
    }

    // Preserve native newest-first order when timestamps are equal or absent
    return sortOrder === 'oldest' ? b.index - a.index : a.index - b.index;
  });

  return filtered.map((entry) => entry.comment);
}

export function splitHighlightMatches(
  text: string,
  query: string
): HighlightPart[] {
  const trimmedQuery = query.trim();
  if (!text || !trimmedQuery) {
    return text ? [{ text, isMatch: false }] : [];
  }

  const lowerText = text.toLowerCase();
  const lowerQuery = trimmedQuery.toLowerCase();
  const parts: HighlightPart[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const matchIdx = lowerText.indexOf(lowerQuery, cursor);
    if (matchIdx === -1) {
      parts.push({ text: text.slice(cursor), isMatch: false });
      break;
    }
    if (matchIdx > cursor) {
      parts.push({ text: text.slice(cursor, matchIdx), isMatch: false });
    }
    const endIdx = matchIdx + trimmedQuery.length;
    parts.push({ text: text.slice(matchIdx, endIdx), isMatch: true });
    cursor = endIdx;
  }

  return parts;
}
