import { describe, expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) =>
    'https://asset.localhost/' + encodeURIComponent(path.replace(/\\/g, '/'))
}));
import { renderNoteMarkdown } from '@/utils/markdown';
import { networkImageUrl } from '@/utils/url';
import { resolveImageFilePath } from './imagePath';
import { scaleImageSource } from './blocks';

describe('note reading paths', () => {
  it.each([
    '![图](https://example.org/image?photo=42&size=2)',
    '![图](HTTPS://example.org/a__b__c.png)',
    '<img src="http://example.org/p.png" data-image-scale="70">',
    '[图](https://example.org/a.png?size=2&color=blue "标题")',
    'https://example.org/a.webp',
    '<https://example.org/a.jpg>'
  ])('keeps remote images out of local attachment resolution: %s', (source) => {
    const html = renderNoteMarkdown(source, 'C:/Notes', 'a.md');
    expect(html).toMatch(/<img src="https?:\/\/example\.org\//i);
    expect(html).not.toContain('asset.localhost');
    expect(html).not.toContain('data-original-path');
    if (source.includes('__')) expect(html).toContain('a__b__c.png');
    if (source.includes('&')) expect(html).toContain('&amp;');
  });

  it('keeps regular links and code intact and scales linked images', () => {
    expect(
      renderNoteMarkdown('[Site](https://example.org/)', '', '')
    ).not.toContain('<img');
    expect(
      renderNoteMarkdown('`https://example.org/a.jpg`', '', '')
    ).not.toContain('<img');
    expect(scaleImageSource('[图](https://example.org/a.png)', 75)).toBe(
      '<img src="https://example.org/a.png" alt="图" data-image-scale="75">'
    );
  });

  it('opens network sources only and retains local Tauri paths', () => {
    const path = 'https://asset.localhost/C%3A%2FNotes%2Fa.png';
    const remote = 'https://img.example.org/a%2Fb?width=5&name=test';
    for (const local of [
      path,
      'asset://localhost/a',
      'file:///C:/a.png',
      '../assets/a.png',
      'javascript:alert(1)',
      'data:image/png;base64,AA'
    ]) {
      expect(networkImageUrl(local)).toBeNull();
    }
    expect(networkImageUrl(remote)).toBe(remote);
    expect(networkImageUrl('//img.example.org/a.jpg')).toBe(
      'https://img.example.org/a.jpg'
    );
    expect(resolveImageFilePath(path, null, '')).toBe('C:\\Notes\\a.png');
    expect(resolveImageFilePath(remote, remote, 'C:/Notes')).toBeNull();
  });

  it('resolves desktop Markdown images with an absolute path and no workspace', () => {
    const html = renderNoteMarkdown(
      '![图](images/a.png)',
      '',
      'C:/Desktop/note.md'
    );
    expect(html).toContain(encodeURIComponent('C:/Desktop/images/a.png'));
    expect(html).toContain('data-original-path="images/a.png"');
  });

  it('keeps image titles out of file paths while supporting legacy pipe widths', () => {
    const html = renderNoteMarkdown(
      '![图](images/a.png "说明")\n\n![旧图](../assets/QA/old.png|320)',
      'C:/Workspace',
      '分类/note.md'
    );
    expect(html).toContain(
      encodeURIComponent('C:/Workspace/分类/images/a.png')
    );
    expect(html).toContain('title="说明"');
    expect(html).toContain('data-original-path="images/a.png"');
    expect(html).toContain(
      encodeURIComponent('C:/Workspace/assets/QA/old.png')
    );
    expect(html).toContain('width="320"');
  });

  it('resolves standard relative images against the note directory and legacy assets against the workspace', () => {
    const source =
      '![local](images/图.png)\n\n<img src="../assets/Java/图.png" data-image-scale="75">';
    const html = renderNoteMarkdown(
      source,
      'C:/Workspace',
      '分类/子分类/Java.md'
    );
    expect(html).toContain(
      encodeURIComponent('C:/Workspace/分类/子分类/images/图.png')
    );
    expect(html).toContain(
      encodeURIComponent('C:/Workspace/assets/Java/图.png')
    );
    expect(html).toContain('data-image-scale="75"');
    expect(html).toContain('data-original-path="../assets/Java/图.png"');
  });

  it('retains malformed percent characters in filenames and escapes HTML attributes', () => {
    expect(() =>
      renderNoteMarkdown(
        '<img src="images/100%.png">',
        'C:/Workspace',
        'Java.md'
      )
    ).not.toThrow();
    const html = renderNoteMarkdown(
      '<img src="images/a.png" onerror="alert(1)"><script>alert(1)</script>',
      'C:/Workspace',
      'Java.md'
    );
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('<script');
  });
});
