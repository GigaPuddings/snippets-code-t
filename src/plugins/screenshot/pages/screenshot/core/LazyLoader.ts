export class LazyLoader {
  static loadOCR() {
    return import('@/plugins/screenshot/utils/ocr');
  }

  static loadOfflineTranslator() {
    return import('@/plugins/translation/utils/offlineTranslator');
  }
}
