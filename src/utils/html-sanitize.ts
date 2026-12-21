import DOMPurify from 'dompurify';
import { isMarkdownColor } from './markdown-color';
import { networkImageUrl } from './url';

const sanitizerConfig = {
  ADD_ATTR: [
    'align',
    'checked',
    'class',
    'data-checked',
    'data-original-path',
    'data-image-scale',
    'data-type',
    'data-code-id',
    'id',
    'rel',
    'target',
    'title',
    'type',
    'width'
  ],
  FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed'],
  FORBID_ATTR: ['style']
};

export function sanitizeHtml(html: string): string {
  if (!html) return '';

  if (typeof window === 'undefined') {
    return html
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(
        /\s(?:href|src)\s*=\s*(?:"javascript:[^"]*"|'javascript:[^']*'|javascript:[^\s>]+)/gi,
        ''
      );
  }

  return DOMPurify.sanitize(html, sanitizerConfig);
}

export function sanitizeNoteHtml(html: string): string {
  if (!html || typeof window === 'undefined') return sanitizeHtml(html);

  // RETURN_DOM returns the sanitized body when only an HTML fragment is requested.
  const body = DOMPurify.sanitize(html, {
    ...sanitizerConfig,
    RETURN_DOM: true
  }) as HTMLElement;
  // Keep the global style ban. Restore only a validated text color after the
  // last sanitization pass, including notes with resolved attachment URLs.
  for (const element of body.querySelectorAll<HTMLElement>(
    'font[data-md-color], span[data-md-color], code[data-md-color]'
  )) {
    const color = element.dataset.mdColor;
    if (isMarkdownColor(color))
      element.style.setProperty('--md-inline-color', color);
    const background = element.dataset.mdBackground;
    if (isMarkdownColor(background))
      element.style.setProperty('--md-inline-background', background);
  }
  // Set the policy after sanitizing and before the preview can load any image.
  // Some CDNs reject requests that identify the desktop app as the referrer.
  for (const image of body.querySelectorAll('img[src]')) {
    if (networkImageUrl(image.getAttribute('src'))) {
      image.setAttribute('referrerpolicy', 'no-referrer');
    }
  }
  return body.innerHTML;
}
