import { getLocalAiConfig, scanLocalAiModels } from '@/api/localAi';
import {
  streamChatWithAi,
  createAiChatStreamRequestId,
  cancelAiChatStream,
  LOCAL_AI_PROVIDER_ID
} from '@/ai';

import { parseAiOcrResponse, type AiOcrResult } from './ocrTranscript';

export { parseAiOcrResponse } from './ocrTranscript';
export type {
  AiOcrResult,
  AiOcrSection,
  AiOcrSectionKind
} from './ocrTranscript';

const AI_OCR_SYSTEM_PROMPT = `你正在执行图片原文转写。像在 AI 聊天中直接阅读图片一样，按视觉阅读顺序从上到下完整读取所有可见文字。
要求：
1. 忠实保留原语言、标点、数字、大小写、标题、段落、列表、代码和表格内容，不翻译、不概括、不解释；
2. 保留原图的换行、空行、缩进、代码标记、表格分隔符，不添加排版；
3. 只输出图片原文，包括图片中已有的 JSON 或 Markdown，不额外添加围栏、标题或说明；
4. 输出前重新检查图片的左、右、上、下区域，确保没有只读取标题、漏掉小字、列表项或末尾内容。`;

const languageHints: Record<string, string> = {
  auto: '自动判断图片文字语言',
  zh: '优先按简体中文识别',
  'zh-tw': '优先按繁体中文识别',
  en: '优先按英文识别',
  ja: '优先按日文识别',
  ko: '优先按韩文识别'
};

const fileNameFromPath = (path: string | null | undefined): string => {
  if (!path) return '';
  return path.split(/[\\/]/).filter(Boolean).pop() || '';
};

export const recognizeImageWithLocalAi = async (
  imageData: string,
  language: string,
  signal: AbortSignal
): Promise<AiOcrResult> => {
  const config = await getLocalAiConfig();
  const modelScan = await scanLocalAiModels(config);
  if (!modelScan.selectedMmprojPath) {
    throw new Error('AI_OCR_VISION_MODEL_UNAVAILABLE');
  }

  signal.throwIfAborted();
  const requestId = createAiChatStreamRequestId();
  const options = {
    providerId: LOCAL_AI_PROVIDER_ID,
    capability: 'vision' as const
  };
  const cancel = () => {
    void cancelAiChatStream(requestId, options).catch(() => {});
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const response = await streamChatWithAi(
      {
        temperature: 0,
        messages: [
          { role: 'system', content: AI_OCR_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `${languageHints[language] || languageHints.auto}。请完整转写这张图片中的全部文字，只输出原文。`
              },
              {
                type: 'image_url',
                image_url: { url: imageData }
              }
            ]
          }
        ],
        enableThinking: false
      },
      () => {},
      { ...options, contextCollection: false, requestId }
    );
    signal.throwIfAborted();
    return {
      ...parseAiOcrResponse(response.content),
      modelName:
        response.modelName ||
        fileNameFromPath(modelScan.selectedModelPath) ||
        'Local Vision'
    };
  } finally {
    signal.removeEventListener('abort', cancel);
  }
};
