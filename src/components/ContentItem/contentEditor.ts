import type { InjectionKey, ShallowRef } from 'vue';
import type { TextEditCommands } from '@/utils/text-edit-commands';

/** Route workspace commands through the loaded document's edit lifecycle. */
export interface ContentEditor {
  id: ContentType['id'];
  title: string;
  workspaceRoot: string;
  rename: (title: string) => void;
  manageTags: () => void;
  changeTag: (source: string, target: string | null) => Promise<void>;
  editCommands: () => TextEditCommands;
}

export const contentEditorKey: InjectionKey<ShallowRef<ContentEditor | null>> =
  Symbol('contentEditor');
