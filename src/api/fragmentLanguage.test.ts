import { invoke } from '@tauri-apps/api/core';
import { describe, expect, it, vi } from 'vitest';
import { addFragment, editFragment, getFragmentContent } from './fragment';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  invoke: vi.fn()
}));
vi.mock('@/utils/error-handler', () => ({
  ErrorHandler: { handle: vi.fn() },
  ErrorType: { API_ERROR: 'API_ERROR' }
}));
vi.mock('@/plugins/attachments/api', () => ({
  syncAttachmentsOnRename: vi.fn()
}));

const filePath = 'E:/workspace/snippet.md';
const revision = {
  expectedRevision: 'original',
  expectedWorkspaceRoot: 'E:/workspace'
};

describe('snippet language storage', () => {
  it.each([
    ['```PY\nprint("hi")\n```', ['JavaScript'], 'python'],
    ['~~~~YML title="config"\r\nenabled: true\r\n~~~~', [], 'yaml'],
    ['```c++\nint main() {}\n```', [], 'cpp'],
    ['```custom-lang\nexample\n```', [], 'custom-lang'],
    ['fn main() {}', ['RUST', 'examples'], 'rust'],
    ['git checkout main', [], 'bash', 'plain']
  ])(
    'saves the declared language for %s and reads it back',
    async (content, tags, language, storedLanguage = 'javascript') => {
      const invokeMock = vi.mocked(invoke);
      invokeMock.mockReset();
      let storedMetadata: unknown;
      invokeMock.mockImplementation(async (command, args) => {
        if (command === 'update_markdown_file') {
          storedMetadata = (args as { metadata: unknown }).metadata;
          return { newPath: null, contentRevision: 'saved' };
        }
        if (command === 'read_markdown_file') {
          return { content, filePath, ...(storedMetadata as object) };
        }
        throw new Error(`Unexpected command: ${command}`);
      });

      await editFragment(
        {
          id: filePath,
          title: 'snippet',
          content,
          category_id: null,
          fragmentType: 'code',
          metadata: { language: storedLanguage },
          tags
        },
        revision
      );

      expect(invokeMock).toHaveBeenCalledWith(
        'update_markdown_file',
        expect.objectContaining({
          ...revision,
          content,
          metadata: expect.objectContaining({ type: 'code', language })
        })
      );
      expect((await getFragmentContent(filePath))?.metadata?.language).toBe(
        language
      );
    }
  );

  it('uses an unambiguous language tag when creating a snippet', async () => {
    vi.mocked(invoke).mockReset().mockResolvedValue(filePath);

    await addFragment({
      fragmentType: 'code',
      metadata: { title: 'snippet' },
      tags: ['PY', 'python']
    });

    expect(invoke).toHaveBeenCalledWith(
      'create_markdown_file',
      expect.objectContaining({
        metadata: expect.objectContaining({ type: 'code', language: 'python' })
      })
    );
  });

  it('does not assign JavaScript to an unmarked snippet with mixed tags', async () => {
    vi.mocked(invoke)
      .mockReset()
      .mockResolvedValue({ newPath: null, contentRevision: 'saved' });

    await editFragment(
      {
        id: filePath,
        title: 'snippet',
        content: 'unmarked text',
        category_id: null,
        fragmentType: 'code',
        tags: ['python', 'rust']
      },
      revision
    );

    expect(invoke).toHaveBeenCalledWith(
      'update_markdown_file',
      expect.objectContaining({
        metadata: expect.objectContaining({ language: undefined })
      })
    );
  });
});
