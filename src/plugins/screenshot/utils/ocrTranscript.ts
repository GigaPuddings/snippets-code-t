import type { OcrResult, OcrTextBlock } from './ocr';
import { isOcrCodeLine } from './ocrCode';

export type AiOcrSectionKind =
  | 'title'
  | 'paragraph'
  | 'list'
  | 'code'
  | 'table';

export interface AiOcrSection {
  type: AiOcrSectionKind;
  text: string;
}

export interface AiOcrResult {
  text: string;
  sections: AiOcrSection[];
  modelName: string;
}

export interface RecognitionSection extends AiOcrSection {
  sourceBlockIds: string[];
  confidence: number | null;
}

export interface ScreenshotRecognitionResult {
  text: string;
  sections: RecognitionSection[];
  modelName: string;
  engine: 'ai' | 'rapidocr';
  blocks: OcrTextBlock[];
  originals: { ai: string | null; rapidocr: string | null };
}

function sectionKind(text: string): AiOcrSectionKind {
  if (/^\s*#{1,6}\s+\S/.test(text) && !text.includes('\n')) return 'title';
  if (/^(?:[ \t]*(?:[-*+•·]|\d+[.)、）])\s+)/.test(text)) return 'list';
  if (/^[ \t]*\|[^\n]*\||^[^\n]*\t[^\n]+\r?\n[^\n]*\t/m.test(text))
    return 'table';
  if (
    /^```|^(?: {4}|\t)\S/m.test(text) ||
    text.trim().split(/\r?\n/).every(isOcrCodeLine)
  )
    return 'code';
  return 'paragraph';
}

export function transcriptSections(text: string): AiOcrSection[] {
  // The screenshot itself may be a JSON document, including one whose key
  // is text_content. Decode the model envelope only at the response boundary.
  if (/^\s*(?:\{|\[)/.test(text)) {
    try {
      JSON.parse(text);
      return [{ type: 'code', text }];
    } catch {
      // Mixed prose and code are handled line by line below.
    }
  }
  const sections: AiOcrSection[] = [];
  let fence = '';
  let fencedLines: string[] = [];
  let previousType: AiOcrSectionKind | undefined;
  for (const line of text.split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      fencedLines.push(line);
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) {
        sections.push({ type: 'code', text: fencedLines.join('\n') });
        fence = '';
      }
      continue;
    }
    if (marker) {
      fence = marker[1];
      fencedLines = [line];
      previousType = undefined;
    } else if (!line.trim()) {
      previousType = undefined;
    } else {
      const type = sectionKind(line);
      if ((type === 'table' || type === 'code') && type === previousType) {
        sections[sections.length - 1].text += '\n' + line;
      } else {
        sections.push({ type, text: line });
      }
      previousType = type;
    }
  }
  if (fence) sections.push({ type: 'code', text: fencedLines.join('\n') });
  return sections;
}

/** Read exactly one response envelope, allowing models that add Markdown fences. */
export function modelResponseField(
  response: string,
  fields: readonly string[]
): string | undefined {
  const output = response.trim();
  const fenced = output.match(/^`{3}(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n`{3}$/i);
  const json = (fenced?.[1] ?? output).trim();
  if (!json.startsWith('{')) return;
  try {
    const value = JSON.parse(json);
    const keys = Object.keys(value);
    if (
      keys.length === 1 &&
      fields.includes(keys[0]) &&
      typeof value[keys[0]] === 'string'
    ) {
      return value[keys[0]];
    }
  } catch {
    // Models on older hosts can still return a literal transcript.
  }
  return undefined;
}

export function parseAiOcrResponse(
  response: string
): Omit<AiOcrResult, 'modelName'> {
  const decoded = modelResponseField(response, ['text_content']);
  if (
    decoded === undefined &&
    /^\s*(?:```(?:json)?\s*)?\{\s*"text_content"\s*:/.test(response)
  ) {
    // An interrupted envelope must not be handed to the translator as code.
    // A complete literal object with additional fields remains a valid transcript.
    const json = response.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
    try {
      JSON.parse(json);
    } catch {
      throw new Error('OCR_RECOGNITION_LOW_QUALITY');
    }
  }
  const text = decoded ?? response;
  if (!text.trim()) throw new Error('AI_OCR_EMPTY_RESPONSE');
  return { text, sections: transcriptSections(text) };
}

const compact = (value: string) => value.replace(/\s/gu, '');

// Establish provenance only when the complete character streams align. The
// offsets distinguish repeated labels, single symbols and punctuation.
function linkSections(
  sections: AiOcrSection[],
  blocks: OcrTextBlock[]
): RecognitionSection[] {
  const records: RecognitionSection[] = sections.map((section) => ({
    ...section,
    sourceBlockIds: [],
    confidence: null
  }));
  if (
    sections.map((s) => compact(s.text)).join('') !==
    blocks.map((b) => compact(b.text)).join('')
  )
    return records;

  let blockIndex = 0;
  let blockStart = 0;
  let sectionStart = 0;
  for (const record of records) {
    const sectionEnd = sectionStart + compact(record.text).length;
    while (blockIndex < blocks.length && blockStart < sectionEnd) {
      const block = blocks[blockIndex];
      const blockEnd = blockStart + compact(block.text).length;
      if (blockEnd > sectionEnd) break;
      if (blockStart >= sectionStart) record.sourceBlockIds.push(block.id);
      blockStart = blockEnd;
      blockIndex++;
    }
    sectionStart = sectionEnd;
  }
  return records;
}

export function chooseTranscript(
  ai: AiOcrResult | null,
  rapid: OcrResult | null
): ScreenshotRecognitionResult | null {
  const blocks = rapid?.blocks || [];
  const blockText = blocks.map((block) => block.text).join('\n');
  const rapidText = rapid?.text.trim() ? rapid.text : blockText;
  const originals = { ai: ai?.text ?? null, rapidocr: rapid?.text ?? null };
  const aiCharacters = compact(ai?.text || '');
  const rapidCharacters = compact(rapidText);
  const blockCharacters = compact(blockText);

  if (
    ai &&
    aiCharacters &&
    (!rapidCharacters || aiCharacters === rapidCharacters) &&
    (!blockCharacters || aiCharacters === blockCharacters)
  ) {
    return {
      ...ai,
      engine: 'ai',
      sections: linkSections(ai.sections, blocks),
      blocks,
      originals
    };
  }
  if (!rapidCharacters) return null;

  // Prefer the actual line detections when the engine's summary omits a block.
  // If the summary carries additional text, retain it without speculative links.
  const text =
    blockCharacters &&
    !rapidCharacters.includes(blockCharacters) &&
    blockCharacters.includes(rapidCharacters)
      ? blockText
      : rapidText;
  const sections =
    blocks.length && compact(text) === blockCharacters
      ? blocks.map((block) => ({
          text: block.text,
          type: sectionKind(block.text),
          sourceBlockIds: [block.id],
          confidence: block.confidence
        }))
      : linkSections(transcriptSections(text), blocks);

  return {
    text,
    engine: 'rapidocr',
    modelName: '',
    sections,
    blocks,
    originals
  };
}
