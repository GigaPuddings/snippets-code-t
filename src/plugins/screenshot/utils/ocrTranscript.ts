import type { OcrResult, OcrTextBlock } from './ocr';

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
    /^```|^(?: {4}|\t)\S|^[ \t]*(?:def |class |function |import |const |let |fn )/m.test(
      text
    )
  )
    return 'code';
  return 'paragraph';
}

export function transcriptSections(text: string): AiOcrSection[] {
  return text
    .split(/\r?\n[ \t]*\r?\n/)
    .filter((part) => part.trim())
    .map((part) => ({
      type: sectionKind(part),
      text: part
    }));
}

// The model is asked for literal image text. JSON, Markdown and indentation
// can all be the subject of the screenshot.
export function parseAiOcrResponse(
  text: string
): Omit<AiOcrResult, 'modelName'> {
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
