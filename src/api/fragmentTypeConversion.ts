import type { FragmentMetadata } from '@/types/database';
import type { MarkdownFile } from '@/types/models';
import {
  readSnippetCodeFence,
  resolveSnippetLanguage
} from '@/utils/fragmentLanguage';

export type FragmentType = 'code' | 'note';

export interface ConvertFragmentTypeUpdates {
  content?: string;
  sourceContent?: string;
  title?: string;
  tags?: string[] | null;
  metadata?: FragmentMetadata | null;
}

export function buildFragmentTypeConversionUpdate(
  currentFile: MarkdownFile,
  targetType: FragmentType,
  updates: ConvertFragmentTypeUpdates = {}
): { content: string; metadata: Partial<MarkdownFile> } {
  const content = updates.content ?? currentFile.content;
  const sourceContent = updates.sourceContent ?? currentFile.content;
  const tags = updates.tags ?? currentFile.tags;
  const storedLanguage = updates.metadata?.language ?? currentFile.language;
  const language =
    readSnippetCodeFence(sourceContent)?.language ??
    resolveSnippetLanguage(content, storedLanguage, tags);

  return {
    content,
    metadata: {
      title: updates.title ?? currentFile.title,
      tags,
      type: targetType,
      language,
      framework:
        (updates.metadata?.framework as string | undefined) ??
        currentFile.framework,
      kind: (updates.metadata?.kind as string | undefined) ?? currentFile.kind
    }
  };
}
