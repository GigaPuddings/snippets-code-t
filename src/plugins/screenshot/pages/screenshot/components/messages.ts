// Bundled with the runtime so newly introduced controls also work on older hosts.
export const captureMessages = {
  'zh-CN': {
    screenshot: {
      working: '正在执行{action}…',
      captureFailed: '无法读取截图，请按 Esc 退出后重试。',
      commands: '操作',
      copyShortcut: '复制（Enter）',
      saveShortcut: '保存原图（{shortcut}）',
      translationOptions: '翻译设置',
      target: '译为',
      autoTarget: '自动（中英互译）',
      online: '在线',
      local: '本地',
      zh: '中文',
      en: '英语',
      ja: '日语',
      ko: '韩语',
      squareHint: '按住 Shift 绘制正方形',
      circleHint: '按住 Shift 绘制正圆',
      angleHint: '按住 Shift 按 45° 步进',
      markerNumber: '序号',
      markerHint: '拖动可移动，双击圆标改编号，双击说明改文字',
      textHint: 'Enter 确认 · Shift+Enter 换行 · Esc 取消',
      pickerHint: 'Shift 切换 HEX / RGB · 点击或按 Q 复制',
      pixelate: '像素化',
      solid: '实心遮挡',
      maskHint: '识别和翻译时会完全遮住涂抹区域',
      reading: '译文阅读',
      pageRegions: {
        header: '页首文字',
        left: '左栏文字',
        right: '右栏文字',
        footer: '页尾文字'
      },
      originalTranscript: '查看识别原文',
      progress: '已处理 {done}/{total} 段',
      failedParagraphs: '{count} 段翻译失败，已保留原文',
      retryFailed: '重试失败段落',
      failedAction: '{action}失败：{error}'
    }
  },
  'en-US': {
    screenshot: {
      working: '{action} in progress…',
      captureFailed:
        'Could not load the capture. Press Esc to close and try again.',
      commands: 'Actions',
      copyShortcut: 'Copy (Enter)',
      saveShortcut: 'Save original ({shortcut})',
      translationOptions: 'Translation settings',
      target: 'Translate to',
      autoTarget: 'Automatic (Chinese / English)',
      online: 'Online',
      local: 'Local',
      zh: 'Chinese',
      en: 'English',
      ja: 'Japanese',
      ko: 'Korean',
      squareHint: 'Hold Shift to draw a square',
      circleHint: 'Hold Shift to draw a circle',
      angleHint: 'Hold Shift to snap to 45° increments',
      markerNumber: 'Number',
      markerHint: 'Drag to move. Double-click the badge or caption to edit it.',
      textHint: 'Enter to apply · Shift+Enter for a new line · Esc to cancel',
      pickerHint: 'Shift switches HEX / RGB · Click or press Q to copy',
      pixelate: 'Pixelate',
      solid: 'Solid mask',
      maskHint: 'Recognition and translation fully cover brushed areas',
      reading: 'Translation reader',
      pageRegions: {
        header: 'Page header',
        left: 'Left column',
        right: 'Right column',
        footer: 'Page footer'
      },
      originalTranscript: 'View original transcript',
      progress: 'Processed {done}/{total} paragraphs',
      failedParagraphs: '{count} failed. Original text retained.',
      retryFailed: 'Retry failed paragraphs',
      failedAction: '{action} failed — {error}'
    }
  }
};
