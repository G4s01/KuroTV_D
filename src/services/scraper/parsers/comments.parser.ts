import * as cheerio from 'cheerio/slim';
import type { AnyNode, Element } from 'domhandler';
import type { AnimeComment, CommentSegment } from '@/types';
import { resolveUrl, sanitizeText, unescapeHtml } from '../utils';

export class CommentAuthError extends Error {
  public readonly code = 'CSRF_EXPIRED' as const;

  constructor(message = 'Sessione o token CSRF dei commenti scaduto.') {
    super(message);
    this.name = 'CommentAuthError';
  }
}

export function isCommentAuthError(error: unknown): error is CommentAuthError {
  if (error instanceof CommentAuthError) return true;
  if (error && typeof error === 'object') {
    const rec = error as { code?: unknown; name?: unknown };
    return rec.code === 'CSRF_EXPIRED' || rec.name === 'CommentAuthError';
  }
  return false;
}

const IT_DATE_TIME_RE =
  /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

export function parseItalianDateTime(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const match = trimmed.match(IT_DATE_TIME_RE);
  if (!match) return undefined;

  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  const hour = match[4] ? parseInt(match[4], 10) : 0;
  const minute = match[5] ? parseInt(match[5], 10) : 0;
  const second = match[6] ? parseInt(match[6], 10) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return undefined;
  }

  const ts = new Date(year, month - 1, day, hour, minute, second).getTime();
  return Number.isFinite(ts) ? ts : undefined;
}

export function extractProfileId(href: string | null | undefined): string | undefined {
  if (!href) return undefined;
  const match = href.match(/\/profile\/(\d+)(?:[/?#]|$)/i);
  return match?.[1];
}

export function sanitizeHttpUrl(
  raw: string | null | undefined,
  baseUrl: string
): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const resolved = resolveUrl(trimmed, baseUrl);
  if (!resolved) return undefined;

  try {
    const parsed = new URL(resolved);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

function appendTextSegment(segments: CommentSegment[], raw: string): void {
  if (!raw) return;
  const prev = segments[segments.length - 1];
  if (prev && prev.type === 'text') {
    prev.text += raw;
  } else {
    segments.push({ type: 'text', text: raw });
  }
}

function normalizeSegmentText(segments: CommentSegment[]): {
  segments: CommentSegment[];
  contentText: string;
} {
  const cleaned: CommentSegment[] = [];

  for (const seg of segments) {
    if (seg.type === 'mention') {
      cleaned.push(seg);
      continue;
    }
    const normalized = unescapeHtml(seg.text)
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F\u007F-\u009F\uFEFF]/g, '')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n');
    if (normalized.length > 0) {
      cleaned.push({ type: 'text', text: normalized });
    }
  }

  // Trim leading/trailing whitespace only on outer text edges
  while (cleaned.length > 0 && cleaned[0].type === 'text') {
    const trimmedStart = cleaned[0].text.replace(/^\s+/, '');
    if (trimmedStart.length === 0) {
      cleaned.shift();
    } else {
      cleaned[0] = { type: 'text', text: trimmedStart };
      break;
    }
  }

  while (cleaned.length > 0 && cleaned[cleaned.length - 1].type === 'text') {
    const idx = cleaned.length - 1;
    const prev = cleaned[idx];
    if (prev.type !== 'text') break;
    const trimmedEnd = prev.text.replace(/\s+$/, '');
    if (trimmedEnd.length === 0) {
      cleaned.pop();
    } else {
      cleaned[idx] = { type: 'text', text: trimmedEnd };
      break;
    }
  }

  const contentText = cleaned
    .map((s) => (s.type === 'text' ? s.text : s.username))
    .join('');

  return { segments: cleaned, contentText };
}

function walkContentNodes(
  $: cheerio.CheerioAPI,
  nodes: AnyNode[],
  baseUrl: string,
  segments: CommentSegment[]
): void {
  for (const node of nodes) {
    if (node.type === 'text') {
      appendTextSegment(segments, node.data || '');
      continue;
    }

    if (node.type !== 'tag') {
      continue;
    }

    const el = node as Element;
    const tag = el.name.toLowerCase();

    // Strip active / untrusted content completely
    if (
      tag === 'script' ||
      tag === 'style' ||
      tag === 'iframe' ||
      tag === 'object' ||
      tag === 'embed' ||
      tag === 'svg' ||
      tag === 'textarea' ||
      tag === 'button' ||
      tag === 'input' ||
      tag === 'select' ||
      tag === 'form'
    ) {
      continue;
    }

    const $el = $(el);

    if (tag === 'br') {
      appendTextSegment(segments, '\n');
      continue;
    }

    if (tag === 'img') {
      if ($el.hasClass('emojione')) {
        const alt = ($el.attr('alt') || '').trim();
        if (alt) {
          appendTextSegment(segments, alt);
        }
      }
      continue;
    }

    if (tag === 'a' && $el.hasClass('user-tag')) {
      const label = sanitizeText($el.text());
      if (label) {
        const href = $el.attr('href') || '';
        const profileUrl = sanitizeHttpUrl(href, baseUrl);
        const userId = extractProfileId(href);
        segments.push({
          type: 'mention',
          username: label,
          userId,
          profileUrl,
        });
      }
      continue;
    }

    const isBlock = tag === 'p' || tag === 'div';
    if (isBlock && segments.length > 0) {
      appendTextSegment(segments, '\n');
    }

    walkContentNodes($, el.children || [], baseUrl, segments);

    if (isBlock) {
      appendTextSegment(segments, '\n');
    }
  }
}

export function parseCommentsHtml(html: string, baseUrl: string): AnimeComment[] {
  const trimmed = (html || '').trim();
  if (!trimmed) {
    return [];
  }

  const $ = cheerio.load(trimmed);
  const wrappers = $('.comment-wrapper');

  if (wrappers.length === 0) {
    const hasEmptyState =
      $('.no-comments, .comment-empty').length > 0 ||
      $('.comment-list, #scrollover').length > 0 ||
      /non ci sono ancora commenti/i.test(trimmed);

    if (hasEmptyState) {
      return [];
    }

    if (
      /invalid csrf|csrf token|forbidden|effettua l'accesso per visualizzare|security check|document\.cookie/i.test(
        trimmed
      ) ||
      /<html\b/i.test(trimmed)
    ) {
      throw new CommentAuthError('Risposta commenti non valida o sessione CSRF scaduta.');
    }

    return [];
  }

  const comments: AnimeComment[] = [];
  const seenIds = new Set<string>();

  wrappers.each((index, wrapperEl) => {
    const $wrapper = $(wrapperEl);
    // Drop hidden inline edit UI if present inside the wrapper
    $wrapper.find('.comment-content-edit').remove();

    const rawId = ($wrapper.attr('data-id') || '').trim();
    const commentId = rawId || `comment-${index}`;
    if (seenIds.has(commentId)) {
      return;
    }
    seenIds.add(commentId);

    const $authorLink = $wrapper.find('.comment-author-name a').first();
    const authorHref =
      $authorLink.attr('href') ||
      $wrapper.find('.comment-avatar').first().attr('href') ||
      '';
    const authorName =
      sanitizeText($authorLink.text()) ||
      sanitizeText($wrapper.find('.comment-author-name').first().text()) ||
      'Utente';
    const authorProfileUrl = sanitizeHttpUrl(authorHref, baseUrl);
    const authorId = extractProfileId(authorHref);

    const rawAvatar =
      $wrapper.find('.comment-author-image').first().attr('src') ||
      $wrapper.find('.comment-author-image').first().attr('data-src') ||
      '';
    const avatarUrl = sanitizeHttpUrl(rawAvatar, baseUrl);

    const $premium = $wrapper.find('.comment-premium').first();
    const isSupporter = $premium.length > 0;
    const supporterLabel = isSupporter
      ? sanitizeText(
          $premium.attr('aria-label') ||
            $premium.attr('data-tippy-content') ||
            $premium.attr('title')
        ) || 'Supporter'
      : undefined;

    const dateText = sanitizeText($wrapper.find('.comment-date').first().text());
    const timestampMs = parseItalianDateTime(dateText);

    const $content = $wrapper.find('.comment-content').first();
    const rawSegments: CommentSegment[] = [];
    if ($content.length > 0) {
      walkContentNodes($, $content.contents().toArray(), baseUrl, rawSegments);
    }

    const { segments, contentText } = normalizeSegmentText(rawSegments);
    if (!contentText) {
      return;
    }

    comments.push({
      id: commentId,
      authorId,
      authorName,
      authorProfileUrl,
      avatarUrl,
      isSupporter,
      supporterLabel,
      dateText,
      timestampMs,
      contentText,
      segments,
    });
  });

  return comments;
}
