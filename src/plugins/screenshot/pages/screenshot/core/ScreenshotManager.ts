import { BaseAnnotation } from './BaseAnnotation';
import { MosaicAnnotation } from '../annotations/MosaicAnnotation';
import { DrawingEngine } from './DrawingEngine';
import { CoordinateSystem } from './CoordinateSystem';
import { EventHandler, canInteractWithAnnotations } from './EventHandler';
import {
  RectangleAnnotation,
  RECTANGLE_ROTATION_HANDLE
} from '../annotations/RectangleAnnotation';
import { loadToolPreferences, saveToolPreferences } from './toolPreferences';
import { AnnotationFactory } from './AnnotationFactory';
import { LazyLoader } from './LazyLoader';
import {
  Point,
  Rect,
  ToolType,
  AnnotationStyle,
  OperationType,
  ColorInfo,
  ColorPickerState,
  OcrTextBlock,
  TranslationOverlay,
  AnnotationData,
  SelectionCandidate
} from './types';
import { invoke } from '@tauri-apps/api/core';
import { currentMonitor } from '@tauri-apps/api/window';
import { logger } from '@/utils/logger';
import i18n from '@/i18n';
import {
  requireScreenshotPlugin,
  screenshotCapabilityError
} from '@/plugins/screenshot/utils/recognition';
import { getPinWindowBounds } from '@/plugins/screenshot/utils/pinWindow';
import { recognizeImageWithLocalAi } from '../../../utils/aiOcr';
import { transcriptSections } from '../../../utils/ocrTranscript';
import {
  groupPageColumns,
  type PageColumn
} from '../../../utils/ocrPageLayout';
import {
  sortOcrTextBlocksByReadingOrder,
  type PageOcrResult
} from '../../../utils/ocr';
import {
  getScreenshotTranslationTarget,
  saveScreenshotTranslationTarget,
  type ScreenshotTranslationTarget
} from '../../../utils/translationLanguages';
import { composeScreenshot, type ScreenshotOutput } from './composeScreenshot';
import { translateParagraphs } from './translateParagraphs';
import { createTranslationLayout } from './translationPreview';
import {
  constrainShapeEndPoint,
  distance,
  rectFromPoints
} from '../utils/geometry';
import { reflowOcrBlocks, type TranslationParagraph } from './OcrLayoutReflow';
import { VisualSnapClient } from './VisualSnapClient';
import { SelectionCandidateStabilizer } from './SelectionCandidateStabilizer';
import {
  findNearbyWindow,
  hasIntentionalPointerMovement,
  type SnappableWindow
} from './WindowSnap';

interface AnnotationHistorySnapshot {
  annotations: AnnotationData[];
  selectedAnnotationId: string | null;
}

interface WindowInfo extends SnappableWindow {
  title: string;
  handle?: number;
  z_order: number; // 原始窗口层级
}

interface UiElementInfo {
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  control_type: number;
  ancestors?: UiElementInfo[];
}

// 截图管理器 - 统一管理截图功能
export class ScreenshotManager {
  private canvas: HTMLCanvasElement;
  private coordinateSystem: CoordinateSystem;
  private drawingEngine: DrawingEngine;
  private eventHandler: EventHandler;
  // 状态管理
  private selectionRect: Rect | null = null;
  private annotations: BaseAnnotation[] = [];
  private currentAnnotation: BaseAnnotation | null = null;
  private selectedAnnotation: BaseAnnotation | null = null;

  // 拖拽状态
  private draggedAnnotation: BaseAnnotation | null = null;
  private dragStartPoint: Point | null = null;
  private resizingAnnotation: BaseAnnotation | null = null;
  private resizeStartBounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null = null;
  private resizeOperation: OperationType | null = null;
  private rectangleHandle: number | null = null;
  private resizeStartData: AnnotationData | null = null;

  // 编辑状态
  private editingAnnotation: BaseAnnotation | null = null;

  // 标注历史记录（用于撤销/恢复）
  private annotationUndoStack: AnnotationHistorySnapshot[] = [];
  private annotationRedoStack: AnnotationHistorySnapshot[] = [];
  private pendingDragSnapshot: AnnotationHistorySnapshot | null = null;
  private pendingResizeSnapshot: AnnotationHistorySnapshot | null = null;

  // 工具设置
  private currentTool: ToolType = ToolType.Select;
  private currentStyle: AnnotationStyle = {
    color: '#ff4444',
    lineWidth: 3,
    opacity: 1
  };
  private textSize = 16;
  private mosaicSize = 8;
  private mosaicMode: 'solid' | 'pixelate' = 'pixelate';
  private translationController?: AbortController;
  private translationBounds?: Rect;
  private layoutTranslation?: ReturnType<typeof createTranslationLayout>;
  private targetPreference = getScreenshotTranslationTarget();
  private copiedTimer?: ReturnType<typeof setTimeout>;
  private pickerComposite?: HTMLCanvasElement;
  private selectionCornerRadius = 0;
  private showGuides = true;
  private toolCursor = 'default';

  // 取色器状态
  private colorPickerState: ColorPickerState = {
    isActive: false,
    isVisible: false, // 默认不可见
    mousePosition: { x: 0, y: 0 },
    showFormat: 'hex',
    zoomFactor: 9, // 使用紧凑奇数采样，让中心像素醒目且面板不挤压底部信息
    isCopied: false
  };

  // 窗口吸附相关
  private allWindows: WindowInfo[] = [];
  private snapThreshold = 30; // 吸附阈值（像素）
  private snappedWindow: WindowInfo | null = null;
  private snappedElement: SelectionCandidate | null = null;
  private readonly elementCandidateStabilizer =
    new SelectionCandidateStabilizer();
  private elementHierarchyPointerAnchor: Point | null = null;
  private elementHierarchySelectionLocked = false;
  private readonly elementHierarchyReleaseThreshold = 8;
  private showSnapPreview = false;
  private captureMonitor = { x: 0, y: 0, scale: 1 };
  private lastPointerPosition: Point | null = null;
  private elementSelectionPointerOrigin: Point | null = null;
  private elementSelectionActivated = false;
  private readonly elementSelectionMoveThreshold = 12;
  private smartDetectionSequence = 0;
  private accessibilityBusy = false;
  private queuedAccessibility: typeof this.pendingSmartDetection = null;
  private smartDetectionTimer: number | null = null;
  private accessibilityDetectionTimer: number | null = null;
  private pendingSmartDetection: {
    mousePos: Point;
    targetWindow: WindowInfo;
    sequence: number;
  } | null = null;

  // 点击拖拽区分
  private pendingSnapCandidate: SelectionCandidate | null = null;
  private dragStartPosition: Point | null = null;
  private readonly dragThreshold = 3; // Logical pixels distinguish a click from a drag.
  private selectionFrame: number | null = null;

  // 节流相关状态
  private throttleTimer: number | null = null;
  private lastThrottledTimestamp = 0;
  private readonly throttleInterval = 33; // ms, 30 FPS (优化性能)

  // 按键状态
  private isShiftPressed = false;

  // 背景图像（预捕获的屏幕）
  private backgroundImage: ImageBitmap | HTMLImageElement | null = null;
  private visualElementDetector: VisualSnapClient | null = null;
  // 是否正在加载完整背景图
  private backgroundError = false;
  private disposed = false;
  readonly firstFrame: Promise<void>;

  // 翻译覆盖层状态
  private translationOverlay: TranslationOverlay = {
    isVisible: false,
    isLoading: false,
    engine: 'bing' // 默认值，实际值由组件初始化时从后端获取并设置
  };

  // 离线模型后端激活状态
  private offlineModelActivated = false;

  // 回调函数
  private onStateChange?: () => void;
  private onTextInputRequest?: (
    position: Point,
    existingAnnotation?: BaseAnnotation
  ) => void;
  private onColorPicked?: (
    colorInfo: ColorInfo,
    format: 'hex' | 'rgb'
  ) => Promise<void>;

  private readonly resizeCanvas = () => {
    if (this.disposed) return;
    this.initCanvas();
    this.pickerComposite = undefined;
    this.visualElementDetector?.close();
    this.visualElementDetector = null;
    this.draw();
  };

  constructor(
    canvas: HTMLCanvasElement,
    onStateChange?: () => void,
    onTextInputRequest?: (
      position: Point,
      existingAnnotation?: BaseAnnotation
    ) => void,
    onColorPicked?: (
      colorInfo: ColorInfo,
      format: 'hex' | 'rgb'
    ) => Promise<void>
  ) {
    this.canvas = canvas;
    this.onStateChange = onStateChange;
    this.onTextInputRequest = onTextInputRequest;
    this.onColorPicked = onColorPicked;

    const preferences = loadToolPreferences();
    this.currentStyle = preferences.currentStyle;
    this.textSize = preferences.textSize;
    this.mosaicSize = preferences.mosaicSize;
    this.mosaicMode = preferences.mosaicMode;
    this.selectionCornerRadius = preferences.selectionCornerRadius;

    this.coordinateSystem = new CoordinateSystem(canvas);
    this.drawingEngine = new DrawingEngine(canvas, this.coordinateSystem);
    this.eventHandler = new EventHandler(canvas, this.coordinateSystem);

    // 绑定鼠标事件
    this.bindMouseEvents();

    // 初始化画布（必须首先执行，设置画布尺寸）
    this.initCanvas();
    window.addEventListener('resize', this.resizeCanvas);

    this.firstFrame = this.loadScreenBackground();
    void this.loadAllWindows().then(() => this.detectInitialWindowSnap());
  }

  private cloneAnnotationData(data: AnnotationData): AnnotationData {
    return {
      ...data,
      points: data.points.map((point) => ({ ...point })),
      style: { ...data.style },
      selected: false,
      hovered: false
    };
  }

  private createHistorySnapshot(): AnnotationHistorySnapshot {
    return {
      annotations: this.annotations.map((annotation) =>
        this.cloneAnnotationData(annotation.getData())
      ),
      selectedAnnotationId: this.selectedAnnotation?.getData().id || null
    };
  }

  private pushAnnotationHistory(): void {
    this.pickerComposite = undefined;
    if (this.translationOverlay.isVisible) this.clearTranslationOverlay();
    this.annotationUndoStack.push(this.createHistorySnapshot());
    this.annotationRedoStack = [];
  }

  private restoreHistorySnapshot(snapshot: AnnotationHistorySnapshot): void {
    this.pickerComposite = undefined;
    this.annotations = snapshot.annotations
      .map((data) => AnnotationFactory.fromData(this.cloneAnnotationData(data)))
      .filter(
        (annotation): annotation is BaseAnnotation => annotation !== null
      );

    this.selectedAnnotation = null;
    this.draggedAnnotation = null;
    this.resizingAnnotation = null;
    this.rectangleHandle = null;
    this.resizeStartData = null;
    this.resizeStartBounds = null;
    this.resizeOperation = null;
    this.editingAnnotation = null;

    if (snapshot.selectedAnnotationId) {
      const selectedAnnotation = this.annotations.find(
        (annotation) =>
          annotation.getData().id === snapshot.selectedAnnotationId
      );
      if (selectedAnnotation) {
        selectedAnnotation.updateData({ selected: true });
        this.selectedAnnotation = selectedAnnotation;
      }
    }

    this.draw();
    this.onStateChange?.();
  }

  // 初始化画布
  private initCanvas(): void {
    const container = this.canvas.parentElement;
    if (!container) return;

    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;

    // 【DPI修复】获取设备像素比 (DPR)
    const dpr = window.devicePixelRatio || 1;

    // 1. 设置 Canvas 的【物理像素尺寸】为：逻辑尺寸 * DPR
    this.canvas.width = Math.round(containerWidth * dpr);
    this.canvas.height = Math.round(containerHeight * dpr);

    // 2. 设置 Canvas 的【CSS 显示尺寸】为逻辑尺寸（保持不变）
    this.canvas.style.width = containerWidth + 'px';
    this.canvas.style.height = containerHeight + 'px';

    // 3. 缩放绘图上下文，解决标注和文字的坐标对应问题
    const ctx = this.canvas.getContext('2d');
    if (ctx) {
      ctx.scale(dpr, dpr);
    }

    // 4. 【优化】在背景图加载前先显示半透明遮罩，避免黑屏
    // 这样用户立即开始截图时不会看到黑色背景
    this.drawPendingState();

    this.coordinateSystem.updateCanvasRect(this.canvas);
  }

  // 绘制等待状态（背景图加载前的中间状态）
  private drawPendingState(): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    // 使用与遮罩层一致的半透明黑色
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.restore();
  }

  private async loadScreenBackground(): Promise<void> {
    try {
      const image = await this.readFrozenFrame();
      if (this.disposed) {
        this.releaseFrozenFrame(image);
        return;
      }
      this.backgroundImage = image;
      this.draw();
    } catch (error) {
      if (this.disposed) return;
      this.backgroundError = true;
      this.onStateChange?.();
      logger.error('[截图] 加载屏幕背景失败', error);
    }
  }

  private async readFrozenFrame(): Promise<ImageBitmap | HTMLImageElement> {
    let bytes: ArrayBuffer;
    try {
      bytes = await invoke<ArrayBuffer>('read_screenshot_frame');
    } catch (error) {
      // The published runtime can also be imported into a host without binary capture.
      if (!/not found|unknown command|未找到命令/i.test(String(error)))
        throw error;
      const encoded = await invoke<string>('get_screenshot_background');
      const image = new Image();
      image.src = `data:${this.detectImageMime(encoded)};base64,${encoded}`;
      await image.decode();
      return image;
    }
    const frame = new DataView(bytes);
    const width = frame.getUint32(0, true);
    const height = frame.getUint32(4, true);
    if (!width || !height || width * height * 4 !== bytes.byteLength - 8)
      throw new Error('Invalid screenshot frame');
    const pixels = new Uint8ClampedArray(bytes, 8);
    return createImageBitmap(new ImageData(pixels, width, height));
  }

  private releaseFrozenFrame(image: ImageBitmap | HTMLImageElement): void {
    if (image instanceof HTMLImageElement) image.removeAttribute('src');
    else image.close();
  }

  private detectImageMime(base64Image: string): 'image/png' | 'image/jpeg' {
    const trimmed = base64Image.trim();

    if (trimmed.startsWith('/9j/')) {
      return 'image/jpeg';
    }

    return 'image/png';
  }

  // 绘制背景图像（支持预览图和完整图）
  private drawBackground(): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    // 只使用完整背景图（不再使用预览图）
    if (!this.backgroundImage) return;

    ctx.save();

    // 【关键】重置变换矩阵，强制使用物理像素坐标系 (1:1)
    // 这样可以确保背景图的每一个像素都精确对应屏幕的一个物理像素，绝不模糊
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 禁用平滑（虽然这里已经是点对点绘制，但加上保险）
    ctx.imageSmoothingEnabled = false;

    // 直接绘制填满整个物理 Canvas
    // 注意：这里的 width/height 已经是乘以 DPR 后的物理尺寸
    ctx.drawImage(
      this.backgroundImage,
      0,
      0,
      this.canvas.width,
      this.canvas.height
    );

    // 恢复之前的绘图状态（恢复 scale，以便后续绘制标注）
    ctx.restore();
  }

  // 加载所有窗口信息（使用预缓存数据 + 重试机制）
  private async loadAllWindows(): Promise<void> {
    try {
      // 【优化】优先使用预缓存的数据，添加重试机制确保缓存就绪
      // 预缓存在 hotkey_screenshot() 中已完成
      type Monitor = typeof this.captureMonitor;
      const readWindows = async () => {
        for (const delay of [50, 150, 300]) {
          if (this.disposed) return [];
          try {
            return await invoke<WindowInfo[]>('get_cached_window_list');
          } catch {
            await new Promise((resolve) => setTimeout(resolve, delay));
          }
        }
        if (this.disposed) return [];
        return invoke<WindowInfo[]>('get_cached_window_list').catch(() =>
          this.disposed ? [] : invoke<WindowInfo[]>('get_all_windows')
        );
      };
      const [windowInfo, windows] = await Promise.all([
        invoke<Monitor>('get_cached_monitor_info').catch(() =>
          invoke<Monitor>('get_window_info')
        ),
        readWindows()
      ]);

      if (this.disposed) return;
      const scale = windowInfo?.scale || 1;
      const screenWidth = window.innerWidth;
      const screenHeight = window.innerHeight;
      this.captureMonitor = {
        x: windowInfo?.x || 0,
        y: windowInfo?.y || 0,
        scale
      };

      // 使用单次遍历优化性能
      this.allWindows = windows
        .filter((win) => this.isValidWindow(win))
        .map((win) => ({
          ...win,
          x: Math.round((win.x - this.captureMonitor.x) / scale),
          y: Math.round((win.y - this.captureMonitor.y) / scale),
          width: Math.round(win.width / scale),
          height: Math.round(win.height / scale)
        }))
        .filter(
          (win) =>
            win.x >= -win.width &&
            win.y >= -win.height &&
            win.x < screenWidth + win.width &&
            win.y < screenHeight + win.height
        );
    } catch (error) {
      logger.error('[截图] 加载窗口列表失败', error);
      this.allWindows = [];
    }
  }

  // 检测初始窗口吸附（在窗口打开时立即调用）
  private async detectInitialWindowSnap(): Promise<void> {
    try {
      if (
        this.disposed ||
        this.dragStartPosition ||
        this.selectionRect ||
        !this.allWindows.length
      )
        return;
      const windowInfo = this.captureMonitor;

      // 尝试获取鼠标位置，如果失败则使用屏幕中心作为初始位置
      let canvasMousePos: Point;
      try {
        const mouseInfo = (await invoke('get_mouse_position')) as {
          x: number;
          y: number;
        };
        const scale = windowInfo?.scale || 1;

        // 转换为canvas坐标
        canvasMousePos = {
          x: Math.round((mouseInfo.x - windowInfo.x) / scale),
          y: Math.round((mouseInfo.y - windowInfo.y) / scale)
        };
      } catch (error) {
        // 如果获取鼠标位置失败，使用屏幕中心
        canvasMousePos = {
          x: Math.round(this.canvas.width / (window.devicePixelRatio || 1) / 2),
          y: Math.round(this.canvas.height / (window.devicePixelRatio || 1) / 2)
        };
      }

      if (this.disposed || this.dragStartPosition || this.selectionRect) return;
      canvasMousePos = this.lastPointerPosition || canvasMousePos;
      // 检测鼠标位置附近的窗口
      const nearbyWindow = this.detectNearbyWindow(canvasMousePos);
      this.lastPointerPosition = canvasMousePos;
      if (!this.elementSelectionPointerOrigin) {
        this.elementSelectionPointerOrigin = { ...canvasMousePos };
      }

      if (nearbyWindow) {
        this.snappedWindow = nearbyWindow;
        this.showSnapPreview = true;
        this.draw();
      } else {
        this.showSnapPreview = true;
        this.draw();
      }
    } catch (error) {
      logger.error('[截图] 初始窗口吸附检测失败', error);
      // 失败不影响正常使用，用户移动鼠标后会重新检测
    }
  }

  // 检查窗口是否有效
  private isValidWindow(win: WindowInfo): boolean {
    // 基本检查
    if (!win.title || win.width < 100 || win.height < 100) {
      return false;
    }

    // 过滤截图相关窗口
    if (
      win.title.includes('screenshot') ||
      win.title.includes('截图') ||
      win.title.includes('Screenshot')
    ) {
      return false;
    }

    // 过滤系统和无关窗口
    const systemTitles = [
      'Program Manager',
      'Desktop Window Manager',
      'Windows Security',
      'Task Manager',
      'Settings',
      'Microsoft Store',
      'Calculator',
      'Windows Input Experience',
      'Microsoft Text Input Application',
      'Windows Shell Experience Host',
      'Action Center',
      'Volume Control',
      'Network Connections',
      'Cortana',
      'Search',
      'Start',
      'Taskbar',
      'System Tray',
      'Notification Area',
      'Clock',
      'Volume',
      'Network',
      'Battery',
      'Power',
      'Language Bar',
      'Input Method Editor',
      'Windows PowerShell',
      'Command Prompt',
      'cmd.exe',
      'powershell.exe'
    ];

    // 检查是否为系统窗口
    for (const sysTitle of systemTitles) {
      if (win.title === sysTitle || win.title.startsWith(sysTitle)) {
        return false;
      }
    }

    // 过滤驱动程序相关窗口
    if (
      win.title.startsWith('NVIDIA') ||
      win.title.startsWith('Intel') ||
      win.title.startsWith('AMD') ||
      win.title.startsWith('Realtek') ||
      win.title.includes('Driver') ||
      win.title.includes('Graphics')
    ) {
      return false;
    }

    // 过滤Windows服务相关窗口
    if (
      win.title.includes('Background Task Host') ||
      win.title.includes('Runtime Broker') ||
      win.title.includes('Service Host') ||
      win.title.includes('Windows Modules Installer') ||
      win.title.includes('System Interrupts') ||
      win.title.includes('Registry') ||
      win.title.includes('dwm.exe') ||
      win.title.includes('explorer.exe') ||
      win.title.includes('winlogon.exe')
    ) {
      return false;
    }

    // 过滤空标题或只有特殊字符的标题
    const cleanTitle = win.title.trim().replace(/[^\w\s\u4e00-\u9fa5]/g, '');
    if (cleanTitle.length < 2) {
      return false;
    }

    return true;
  }

  private detectNearbyWindow(mousePos: Point): WindowInfo | null {
    return findNearbyWindow(this.allWindows, mousePos, this.snapThreshold);
  }

  private getFullscreenCandidate(): SelectionCandidate {
    const dpr = window.devicePixelRatio || 1;
    return {
      rect: {
        x: 0,
        y: 0,
        width: this.canvas.width / dpr,
        height: this.canvas.height / dpr
      },
      kind: 'fullscreen'
    };
  }

  private getActiveSelectionCandidate(): SelectionCandidate | null {
    if (this.snappedElement) return this.snappedElement;
    return this.getFallbackSelectionCandidate();
  }

  private getSelectableCandidate(mousePos: Point): SelectionCandidate | null {
    if (this.snappedElement) {
      const { rect } = this.snappedElement;
      const containsPointer =
        mousePos.x >= rect.x &&
        mousePos.x <= rect.x + rect.width &&
        mousePos.y >= rect.y &&
        mousePos.y <= rect.y + rect.height;
      if (containsPointer) return this.snappedElement;
    }
    return this.getFallbackSelectionCandidate();
  }

  private getFallbackSelectionCandidate(): SelectionCandidate | null {
    if (this.snappedWindow) {
      return {
        rect: {
          x: this.snappedWindow.x,
          y: this.snappedWindow.y,
          width: this.snappedWindow.width,
          height: this.snappedWindow.height
        },
        kind: 'window'
      };
    }
    return this.lastPointerPosition ? this.getFullscreenCandidate() : null;
  }

  private updateElementSelectionIntent(mousePos: Point): void {
    if (this.elementSelectionActivated) return;
    if (!this.elementSelectionPointerOrigin) {
      this.elementSelectionPointerOrigin = { ...mousePos };
      return;
    }

    if (
      hasIntentionalPointerMovement(
        this.elementSelectionPointerOrigin,
        mousePos,
        this.elementSelectionMoveThreshold
      )
    ) {
      this.elementSelectionActivated = true;
    }
  }

  private scheduleUiElementDetection(
    mousePos: Point,
    targetWindow: WindowInfo
  ): void {
    const sequence = ++this.smartDetectionSequence;
    this.pendingSmartDetection = {
      mousePos: { ...mousePos },
      targetWindow,
      sequence
    };

    // 移动期间按帧节流视觉检测，避免“必须停下鼠标才出现候选框”。
    if (this.smartDetectionTimer === null) {
      this.smartDetectionTimer = window.setTimeout(() => {
        this.smartDetectionTimer = null;
        const pending = this.pendingSmartDetection;
        if (pending) {
          this.requestVisualCandidate(
            pending.mousePos,
            pending.targetWindow,
            pending.sequence,
            false
          );
        }
      }, 24);
    }

    // UI Automation 成本更高，只在指针短暂停稳后用于精确修正候选框。
    if (this.accessibilityDetectionTimer !== null) {
      window.clearTimeout(this.accessibilityDetectionTimer);
    }
    this.accessibilityDetectionTimer = window.setTimeout(() => {
      this.accessibilityDetectionTimer = null;
      const pending = this.pendingSmartDetection;
      this.pendingSmartDetection = null;
      if (pending) {
        this.queuedAccessibility = pending;
        void this.probeLatestAccessibility();
      }
    }, 50);
  }

  private async probeLatestAccessibility(): Promise<void> {
    if (this.accessibilityBusy) return;
    this.accessibilityBusy = true;
    try {
      while (this.queuedAccessibility) {
        const { mousePos, targetWindow, sequence } = this.queuedAccessibility;
        this.queuedAccessibility = null;
        if (sequence === this.smartDetectionSequence)
          await this.detectUiElement(mousePos, targetWindow, sequence);
      }
    } finally {
      this.accessibilityBusy = false;
    }
  }

  private async detectUiElement(
    mousePos: Point,
    targetWindow: WindowInfo,
    sequence: number
  ): Promise<void> {
    if (!targetWindow.handle) {
      this.requestVisualCandidate(mousePos, targetWindow, sequence, true);
      return;
    }

    const scale = this.captureMonitor.scale || 1;
    const screenX = Math.round(this.captureMonitor.x + mousePos.x * scale);
    const screenY = Math.round(this.captureMonitor.y + mousePos.y * scale);

    try {
      const element = await invoke<UiElementInfo | null>(
        'get_ui_element_at_point',
        {
          windowHandle: targetWindow.handle,
          x: screenX,
          y: screenY
        }
      );
      if (
        sequence !== this.smartDetectionSequence ||
        this.snappedWindow !== targetWindow
      ) {
        return;
      }

      if (!element) {
        this.requestVisualCandidate(mousePos, targetWindow, sequence, true);
        return;
      }

      const hierarchy = this.buildElementHierarchy(
        element,
        mousePos,
        targetWindow,
        scale
      );
      if (hierarchy.length === 0) {
        this.requestVisualCandidate(mousePos, targetWindow, sequence, true);
        return;
      }

      // A later visual reply for this hover must not replace the precise hierarchy.
      this.smartDetectionSequence++;
      this.elementHierarchySelectionLocked = false;
      this.elementHierarchyPointerAnchor = null;
      this.applyStabilizedElementUpdate(
        this.elementCandidateStabilizer.setHierarchy(hierarchy)
      );
    } catch {
      this.requestVisualCandidate(mousePos, targetWindow, sequence, true);
    }
  }

  private requestVisualCandidate(
    mousePos: Point,
    targetWindow: WindowInfo,
    sequence: number,
    finalized: boolean
  ): void {
    if (
      !this.backgroundImage ||
      sequence !== this.smartDetectionSequence ||
      this.snappedWindow !== targetWindow
    ) {
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    this.visualElementDetector ??= new VisualSnapClient(
      this.backgroundImage,
      this.canvas.width / dpr,
      this.canvas.height / dpr
    );
    this.visualElementDetector.detect({
      point: mousePos,
      bounds: targetWindow,
      receive: (rect) => {
        if (
          sequence !== this.smartDetectionSequence ||
          this.snappedWindow !== targetWindow
        )
          return;
        this.elementCandidateStabilizer.clearHierarchy();
        if (finalized) {
          this.elementHierarchySelectionLocked = false;
          this.elementHierarchyPointerAnchor = null;
        }
        this.updateElementCandidate(rect, finalized);
      }
    });
  }

  private updateElementCandidate(rect: Rect | null, finalized: boolean): void {
    const update = finalized
      ? this.elementCandidateStabilizer.finalize(rect)
      : this.elementCandidateStabilizer.preview(rect);
    this.applyStabilizedElementUpdate(update);
  }

  private applyStabilizedElementUpdate(
    update: ReturnType<SelectionCandidateStabilizer['preview']>
  ): void {
    this.snappedElement = update.rect
      ? { rect: update.rect, kind: 'element' }
      : null;
    if (update.changed) this.draw();
  }

  private buildElementHierarchy(
    element: UiElementInfo,
    mousePos: Point,
    targetWindow: WindowInfo,
    scale: number
  ): Rect[] {
    const hierarchy: Rect[] = [];
    const previewRect = this.snappedElement?.rect;
    if (
      previewRect &&
      this.isSelectableElementRect(previewRect, mousePos, targetWindow)
    ) {
      hierarchy.push({ ...previewRect });
    }

    for (const candidate of [element, ...(element.ancestors || [])]) {
      const rect = this.toCanvasElementRect(candidate, scale);
      if (this.isSelectableElementRect(rect, mousePos, targetWindow)) {
        hierarchy.push(rect);
      }
    }

    hierarchy.push({
      x: targetWindow.x,
      y: targetWindow.y,
      width: targetWindow.width,
      height: targetWindow.height
    });
    return hierarchy;
  }

  private toCanvasElementRect(element: UiElementInfo, scale: number): Rect {
    return {
      x: Math.round((element.x - this.captureMonitor.x) / scale),
      y: Math.round((element.y - this.captureMonitor.y) / scale),
      width: Math.round(element.width / scale),
      height: Math.round(element.height / scale)
    };
  }

  private isSelectableElementRect(
    rect: Rect,
    mousePos: Point,
    targetWindow: WindowInfo
  ): boolean {
    const isInsideWindow =
      rect.x >= targetWindow.x - 2 &&
      rect.y >= targetWindow.y - 2 &&
      rect.x + rect.width <= targetWindow.x + targetWindow.width + 2 &&
      rect.y + rect.height <= targetWindow.y + targetWindow.height + 2;
    const containsPointer =
      mousePos.x >= rect.x &&
      mousePos.x <= rect.x + rect.width &&
      mousePos.y >= rect.y &&
      mousePos.y <= rect.y + rect.height;
    return (
      rect.width >= 8 && rect.height >= 8 && isInsideWindow && containsPointer
    );
  }

  private cycleElementHierarchy(direction: number): boolean {
    if (this.currentTool !== ToolType.Select || this.selectionRect)
      return false;
    const update = this.elementCandidateStabilizer.cycleHierarchy(direction);
    if (!update) return false;

    // Invalidate any delayed detection that started before the user chose a
    // hierarchy level, otherwise its response could jump back to the child.
    this.cancelSmartDetection();
    this.elementHierarchySelectionLocked = true;
    this.elementHierarchyPointerAnchor = this.lastPointerPosition
      ? { ...this.lastPointerPosition }
      : null;
    this.applyStabilizedElementUpdate(update);
    return true;
  }

  private shouldHoldElementHierarchy(mousePos: Point): boolean {
    if (!this.elementHierarchySelectionLocked) return false;
    if (
      this.elementHierarchyPointerAnchor &&
      distance(this.elementHierarchyPointerAnchor, mousePos) <=
        this.elementHierarchyReleaseThreshold
    ) {
      return true;
    }

    this.elementHierarchySelectionLocked = false;
    this.elementHierarchyPointerAnchor = null;
    this.elementCandidateStabilizer.clearHierarchy();
    return false;
  }

  private cancelSmartDetection(): void {
    this.smartDetectionSequence += 1;
    if (this.smartDetectionTimer !== null) {
      window.clearTimeout(this.smartDetectionTimer);
      this.smartDetectionTimer = null;
    }
    if (this.accessibilityDetectionTimer !== null) {
      window.clearTimeout(this.accessibilityDetectionTimer);
      this.accessibilityDetectionTimer = null;
    }
    this.pendingSmartDetection = null;
    this.queuedAccessibility = null;
  }

  // 事件处理器引用（用于清理）
  private mouseDownHandler = this.handleMouseDown.bind(this);
  private mouseMoveHandler = this.handleMouseMove.bind(this);
  private mouseUpHandler = this.handleMouseUp.bind(this);
  private wheelHandler = this.handleWheel.bind(this);
  private doubleClickHandler = this.handleDoubleClick.bind(this);
  private keyDownHandler = this.handleKeyDownInternal.bind(this);
  private keyUpHandler = this.handleKeyUp.bind(this);

  // 绑定鼠标事件
  private bindMouseEvents(): void {
    this.canvas.addEventListener('mousedown', this.mouseDownHandler);
    this.canvas.addEventListener('mousemove', this.mouseMoveHandler);
    this.canvas.addEventListener('mouseup', this.mouseUpHandler);
    this.canvas.addEventListener('wheel', this.wheelHandler, {
      passive: false
    });
    this.canvas.addEventListener('dblclick', this.doubleClickHandler);

    // 绑定键盘事件
    window.addEventListener('keydown', this.keyDownHandler);
    window.addEventListener('keyup', this.keyUpHandler);
  }

  // 鼠标按下处理
  private handleMouseDown(event: MouseEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const mousePos = this.coordinateSystem.getCanvasPosition(event);
    this.lastPointerPosition = mousePos;
    const operationType = this.eventHandler.getOperationType(
      mousePos,
      this.currentTool,
      this.selectionRect,
      this.annotations
    );

    // 开始绘制操作
    if (operationType !== OperationType.None) {
      this.eventHandler.setCurrentOperation(operationType);
      this.eventHandler.startDrawing(mousePos);

      // 根据操作类型执行相应操作
      switch (operationType) {
        case OperationType.Drawing:
          if (this.currentTool === ToolType.Select) {
            this.pendingSnapCandidate = this.selectionRect
              ? null
              : this.getSelectableCandidate(mousePos);
            this.dragStartPosition = { ...mousePos };
            this.cancelSmartDetection();
            this.visualElementDetector?.close();
            this.visualElementDetector = null;
            this.showSnapPreview = false;
            this.selectionRect = null;
            this.draw(); // Remove the last hover outline from the frozen canvas once.
            this.onStateChange?.();
          }
          break;

        case OperationType.DrawingRect:
        case OperationType.DrawingEllipse:
        case OperationType.DrawingLine:
        case OperationType.DrawingArrow:
        case OperationType.DrawingPen:
        case OperationType.DrawingMosaic:
        case OperationType.DrawingMarker:
          this.startAnnotation(mousePos);
          break;

        case OperationType.DrawingText:
          this.startTextInput(mousePos);
          this.eventHandler.stopDrawing(); // 文字输入不需要绘制状态
          break;

        case OperationType.ColorPicking:
          this.handleColorPicking(mousePos);
          this.eventHandler.stopDrawing(); // 取色不需要绘制状态
          break;

        case OperationType.Pinning:
          // 贴图模式
          if (this.selectionRect) {
            this.createPinWindow();
            this.eventHandler.stopDrawing(); // 贴图不需要绘制状态
          }
          break;

        case OperationType.EditingAnnotation:
          this.selectAnnotationAtPoint(mousePos);
          // 如果是文字标注，开始编辑
          if (
            this.selectedAnnotation &&
            this.selectedAnnotation.getData().type === ToolType.Text
          ) {
            this.startTextInput(
              this.selectedAnnotation.getData().points[0],
              this.selectedAnnotation
            );
          }
          break;

        case OperationType.MovingAnnotation:
          this.startAnnotationDrag(mousePos);
          break;

        case OperationType.ResizingAnnotationNW:
        case OperationType.ResizingAnnotationSE:
        case OperationType.TransformingAnnotation:
          this.startAnnotationResize(mousePos, operationType);
          break;

        case OperationType.Moving:
        case OperationType.ResizingNW:
        case OperationType.ResizingNE:
        case OperationType.ResizingSW:
        case OperationType.ResizingSE:
        case OperationType.ResizingN:
        case OperationType.ResizingS:
        case OperationType.ResizingW:
        case OperationType.ResizingE:
          // 选择框操作，不需要额外处理
          break;
      }
    }
  }

  // 鼠标移动处理
  private handleMouseMove(event: MouseEvent): void {
    const mousePos = this.coordinateSystem.getCanvasPosition(event);
    this.lastPointerPosition = mousePos;
    const drawingState = this.eventHandler.getDrawingState();

    if (drawingState.isDrawing) {
      // 更新鼠标位置
      this.eventHandler.updateMousePosition(mousePos);

      if (this.dragStartPosition) {
        this.updateManualSelection(mousePos);
        if (this.selectionRect && this.selectionFrame == null) {
          this.selectionFrame = requestAnimationFrame(() => {
            this.selectionFrame = null;
            this.onStateChange?.();
          });
        }
        return;
      }

      if (this.currentAnnotation) {
        // 更新当前标注
        this.updateCurrentAnnotation(mousePos);
      } else if (this.draggedAnnotation) {
        // 拖拽标注
        this.updateAnnotationDrag(mousePos);
      } else if (this.resizingAnnotation) {
        // 缩放标注
        this.updateAnnotationResize(mousePos);
      } else if (this.selectionRect && this.currentTool === ToolType.Select) {
        // 更新选择框
        this.updateSelectionRect(mousePos, drawingState);
      }
      this.draw();
      this.onStateChange?.();
    } else {
      // 非绘制状态时检测窗口吸附
      if (this.currentTool === ToolType.Select && !this.selectionRect) {
        this.updateElementSelectionIntent(mousePos);
        const nearbyWindow = this.detectNearbyWindow(mousePos);
        let holdHierarchySelection = false;

        if (nearbyWindow !== this.snappedWindow) {
          this.cancelSmartDetection();
          this.snappedWindow = nearbyWindow;
          this.snappedElement = null;
          this.elementCandidateStabilizer.reset();
          this.elementHierarchySelectionLocked = false;
          this.elementHierarchyPointerAnchor = null;
          this.showSnapPreview = true;
          this.draw();
        } else {
          holdHierarchySelection = this.shouldHoldElementHierarchy(mousePos);
        }
        if (!this.showSnapPreview) {
          this.showSnapPreview = true;
          this.draw();
        }
        if (
          nearbyWindow &&
          this.elementSelectionActivated &&
          !holdHierarchySelection
        ) {
          this.scheduleUiElementDetection(mousePos, nearbyWindow);
        }
      }

      // 悬停只切换光标，不高亮或重绘已有对象。
      this.updateCursorForPosition(mousePos);

      // 如果在取色模式下，更新鼠标位置并实时获取颜色预览
      if (this.currentTool === ToolType.ColorPicker && this.selectionRect) {
        // 检查鼠标是否在选择区域内
        const isInside = this.coordinateSystem.isPointInRect(
          mousePos,
          this.selectionRect
        );

        if (isInside) {
          this.colorPickerState.isVisible = true;
          // 1. 立即更新UI位置
          this.colorPickerState.mousePosition = mousePos;
          this.draw(); // 立即重绘以移动UI

          // 2. 使用节流更新UI内容（放大镜图像和颜色）
          this.throttledUpdateColorPreview(mousePos);
        } else {
          // 如果鼠标移出区域，则隐藏UI
          if (this.colorPickerState.isVisible) {
            this.colorPickerState.isVisible = false;
            this.draw();
          }
        }
      }
    }
  }

  private handleWheel(event: WheelEvent): void {
    if (event.deltaY === 0) return;
    if (this.cycleElementHierarchy(event.deltaY > 0 ? 1 : -1)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  private updateManualSelection(point: Point): void {
    const start = this.dragStartPosition;
    if (
      !start ||
      (!this.selectionRect && distance(start, point) <= this.dragThreshold)
    )
      return;
    this.pendingSnapCandidate = null;
    this.selectionRect = rectFromPoints(start, point);
  }

  // 鼠标抬起处理
  private handleMouseUp(event: MouseEvent): void {
    const drawingState = this.eventHandler.getDrawingState();

    if (drawingState.isDrawing) {
      const mousePos = this.coordinateSystem.getCanvasPosition(event);
      this.lastPointerPosition = mousePos;
      // A fast release can precede the final mousemove event.
      if (this.dragStartPosition) this.updateManualSelection(mousePos);
      if (this.selectionFrame != null)
        cancelAnimationFrame(this.selectionFrame);
      this.selectionFrame = null;
      if (this.draggedAnnotation) this.updateAnnotationDrag(mousePos);
      if (this.resizingAnnotation) this.updateAnnotationResize(mousePos);
      // 结束绘制状态
      this.eventHandler.stopDrawing();

      // 检查是否处于待定吸附状态（说明是点击而非拖拽）
      if (this.pendingSnapCandidate && !this.selectionRect) {
        this.selectionRect = { ...this.pendingSnapCandidate.rect };
      }

      // 清理待定状态和吸附预览状态
      this.pendingSnapCandidate = null;
      this.dragStartPosition = null;
      this.snappedWindow = null;
      this.snappedElement = null;
      this.elementCandidateStabilizer.reset();
      this.elementHierarchySelectionLocked = false;
      this.elementHierarchyPointerAnchor = null;
      this.showSnapPreview = false;
      this.cancelSmartDetection();

      // 完成标注
      this.finishAnnotation();

      // 完成标注拖拽
      this.finishAnnotationDrag();

      // 完成标注缩放
      this.finishAnnotationResize();
      if (this.lastPointerPosition)
        this.updateCursorForPosition(this.lastPointerPosition);

      // 如果选择区域太小，清除选择
      if (
        this.selectionRect &&
        (Math.abs(this.selectionRect.width) < 10 ||
          Math.abs(this.selectionRect.height) < 10)
      ) {
        this.selectionRect = null;
      } else if (this.selectionRect) {
        // 标准化选择框（处理负宽高）
        if (this.selectionRect.width < 0) {
          this.selectionRect.x += this.selectionRect.width;
          this.selectionRect.width = Math.abs(this.selectionRect.width);
        }
        if (this.selectionRect.height < 0) {
          this.selectionRect.y += this.selectionRect.height;
          this.selectionRect.height = Math.abs(this.selectionRect.height);
        }
      }

      this.draw();
      this.onStateChange?.();
    }
  }

  // 双击处理
  private handleDoubleClick(event: MouseEvent): void {
    if (!canInteractWithAnnotations(this.currentTool)) return;
    const mousePos = this.coordinateSystem.getCanvasPosition(event);
    const clickedAnnotation = this.eventHandler.getAnnotationAtPoint(
      mousePos,
      this.annotations
    );

    if (
      clickedAnnotation?.getData().type === ToolType.Text ||
      clickedAnnotation?.getData().type === ToolType.Marker
    ) {
      // 编辑文字标注
      this.clearSelection();
      clickedAnnotation.updateData({ selected: true });
      this.selectedAnnotation = clickedAnnotation;
      this.startTextInput(mousePos, clickedAnnotation);
    }
  }

  // 键盘按下处理（内部）
  private handleKeyDownInternal(event: KeyboardEvent): void {
    if (event.key === 'Shift') {
      this.isShiftPressed = true;
    }
  }

  // 键盘抬起处理
  private handleKeyUp(event: KeyboardEvent): void {
    if (event.key === 'Shift') {
      this.isShiftPressed = false;
    }
  }

  // 更新选择框
  private updateSelectionRect(mousePos: Point, drawingState: any): void {
    if (!this.selectionRect) return;

    const currentOperation = drawingState.currentOperation;
    const deltaX = mousePos.x - drawingState.lastMousePos.x;
    const deltaY = mousePos.y - drawingState.lastMousePos.y;

    switch (currentOperation) {
      case OperationType.Moving:
        // 移动选择框
        this.selectionRect.x += deltaX;
        this.selectionRect.y += deltaY;
        break;

      case OperationType.ResizingNW:
        this.selectionRect.x += deltaX;
        this.selectionRect.y += deltaY;
        this.selectionRect.width -= deltaX;
        this.selectionRect.height -= deltaY;
        break;

      case OperationType.ResizingNE:
        this.selectionRect.y += deltaY;
        this.selectionRect.width += deltaX;
        this.selectionRect.height -= deltaY;
        break;

      case OperationType.ResizingSW:
        this.selectionRect.x += deltaX;
        this.selectionRect.width -= deltaX;
        this.selectionRect.height += deltaY;
        break;

      case OperationType.ResizingSE:
        this.selectionRect.width += deltaX;
        this.selectionRect.height += deltaY;
        break;

      case OperationType.ResizingN:
        this.selectionRect.y += deltaY;
        this.selectionRect.height -= deltaY;
        break;

      case OperationType.ResizingS:
        this.selectionRect.height += deltaY;
        break;

      case OperationType.ResizingW:
        this.selectionRect.x += deltaX;
        this.selectionRect.width -= deltaX;
        break;

      case OperationType.ResizingE:
        this.selectionRect.width += deltaX;
        break;
    }

    // 确保最小尺寸
    if (this.selectionRect.width < 10) {
      this.selectionRect.width = 10;
    }
    if (this.selectionRect.height < 10) {
      this.selectionRect.height = 10;
    }
  }

  // 选择指定位置的标注
  private selectAnnotationAtPoint(mousePos: Point): void {
    const annotationAtPoint = this.eventHandler.getAnnotationAtPoint(
      mousePos,
      this.annotations
    );

    if (annotationAtPoint && annotationAtPoint !== this.selectedAnnotation) {
      // 清除之前的选择状态
      if (this.selectedAnnotation) {
        this.selectedAnnotation.updateData({ selected: false });
      }

      // 设置新的选择状态
      this.selectedAnnotation = annotationAtPoint;
      this.selectedAnnotation.updateData({ selected: true });

      // 如果是文字标注，可以进入编辑模式
      if (this.selectedAnnotation.getData().type === ToolType.Text) {
        this.startTextInput(mousePos, this.selectedAnnotation);
      }

      this.draw();
      this.onStateChange?.();
    }
  }

  // 开始标注拖拽
  private startAnnotationDrag(mousePos: Point): void {
    const annotationAtPoint = this.eventHandler.getAnnotationAtPoint(
      mousePos,
      this.annotations
    );

    if (annotationAtPoint) {
      this.draggedAnnotation = annotationAtPoint;
      this.dragStartPoint = mousePos;
      this.pendingDragSnapshot = this.createHistorySnapshot();
      this.updateCursor('move');

      // 确保标注被选中
      if (this.selectedAnnotation !== annotationAtPoint) {
        if (this.selectedAnnotation) {
          this.selectedAnnotation.updateData({ selected: false });
        }
        this.selectedAnnotation = annotationAtPoint;
        this.selectedAnnotation.updateData({ selected: true });
      }
    }
  }

  // 更新标注拖拽
  private updateAnnotationDrag(mousePos: Point): void {
    if (!this.draggedAnnotation || !this.dragStartPoint) return;

    const deltaX = mousePos.x - this.dragStartPoint.x;
    const deltaY = mousePos.y - this.dragStartPoint.y;

    // 计算新的位置（相对于起始点）
    this.draggedAnnotation.move(deltaX, deltaY);

    // 边界检查：确保不超出选择框
    this.constrainAnnotationToBounds(this.draggedAnnotation);

    // 更新拖拽起始点为当前位置，这样下次移动是相对的
    this.dragStartPoint = mousePos;
  }

  // 完成标注拖拽
  private finishAnnotationDrag(): void {
    if (this.draggedAnnotation) {
      if (this.pendingDragSnapshot) {
        const currentData = this.draggedAnnotation.getData();
        const previousData = this.pendingDragSnapshot.annotations.find(
          (data) => data.id === currentData.id
        );
        const hasMoved = previousData
          ? JSON.stringify(previousData.points) !==
            JSON.stringify(currentData.points)
          : false;

        if (hasMoved) {
          this.annotationUndoStack.push(this.pendingDragSnapshot);
          this.annotationRedoStack = [];
        }

        this.pendingDragSnapshot = null;
      }
      this.draggedAnnotation = null;
      this.dragStartPoint = null;
    }
  }

  // 开始标注缩放
  private startAnnotationResize(
    mousePos: Point,
    operation: OperationType
  ): void {
    const annotationAtPoint = this.eventHandler.getAnnotationAtPoint(
      mousePos,
      this.annotations
    );

    if (annotationAtPoint) {
      this.resizingAnnotation = annotationAtPoint;
      this.resizeOperation = operation;
      this.pendingResizeSnapshot = this.createHistorySnapshot();
      this.resizeStartData = this.cloneAnnotationData(
        annotationAtPoint.getData()
      );
      this.rectangleHandle =
        annotationAtPoint instanceof RectangleAnnotation
          ? annotationAtPoint.getControlPointAtPosition(mousePos)
          : null;
      if (
        annotationAtPoint instanceof RectangleAnnotation &&
        this.rectangleHandle !== null
      ) {
        this.updateCursor(
          this.rectangleHandle === RECTANGLE_ROTATION_HANDLE
            ? 'grabbing'
            : annotationAtPoint.getControlPointCursor(this.rectangleHandle)
        );
      }

      const bounds = annotationAtPoint.getBounds();
      if (bounds) {
        this.resizeStartBounds = { ...bounds };
      }

      // 确保标注被选中
      if (this.selectedAnnotation !== annotationAtPoint) {
        if (this.selectedAnnotation) {
          this.selectedAnnotation.updateData({ selected: false });
        }
        this.selectedAnnotation = annotationAtPoint;
        this.selectedAnnotation.updateData({ selected: true });
      }
    }
  }

  // 更新标注缩放
  private updateAnnotationResize(mousePos: Point): void {
    if (
      !this.resizingAnnotation ||
      !this.resizeStartBounds ||
      !this.resizeOperation
    )
      return;

    const data = this.resizingAnnotation.getData();
    if (data.points.length < 2) return;

    if (
      this.resizingAnnotation instanceof RectangleAnnotation &&
      this.rectangleHandle !== null &&
      this.resizeStartData
    ) {
      this.resizingAnnotation.updateControlPoint(
        this.rectangleHandle,
        mousePos,
        this.resizeStartData,
        this.isShiftPressed
      );
      this.constrainAnnotationToBounds(this.resizingAnnotation);
      return;
    }

    const startPoint = data.points[0];

    // 根据缩放操作更新终点
    // let newEndPoint: Point

    switch (this.resizeOperation) {
      case OperationType.ResizingAnnotationNW:
        // 起点拖拽：起点移动，终点不变
        this.resizingAnnotation.updateData({
          points: [mousePos, data.points[1]]
        });
        break;

      case OperationType.ResizingAnnotationSE:
        // 终点拖拽：终点移动，起点不变
        this.resizingAnnotation.updateData({
          points: [startPoint, mousePos]
        });
        break;
    }

    // 边界检查：确保不超出选择框
    this.constrainAnnotationToBounds(this.resizingAnnotation);
  }

  // 完成标注缩放
  private finishAnnotationResize(): void {
    if (this.resizingAnnotation) {
      if (this.pendingResizeSnapshot) {
        const currentData = this.resizingAnnotation.getData();
        const previousData = this.pendingResizeSnapshot.annotations.find(
          (data) => data.id === currentData.id
        );
        const hasResized = previousData
          ? JSON.stringify(previousData.points) !==
              JSON.stringify(currentData.points) ||
            Math.abs(
              (previousData.rotation ?? 0) - (currentData.rotation ?? 0)
            ) > 0.000001
          : false;

        if (hasResized) {
          this.annotationUndoStack.push(this.pendingResizeSnapshot);
          this.annotationRedoStack = [];
        }

        this.pendingResizeSnapshot = null;
      }
      this.resizingAnnotation = null;
      this.resizeStartBounds = null;
      this.resizeOperation = null;
      this.rectangleHandle = null;
      this.resizeStartData = null;
    }
  }

  // 边界约束：确保标注不超出选择框
  private constrainAnnotationToBounds(annotation: BaseAnnotation): void {
    if (!this.selectionRect) return;

    if (annotation instanceof RectangleAnnotation) {
      annotation.constrainToBounds(this.selectionRect);
      return;
    }

    const bounds = annotation.getBounds();
    if (!bounds) return;

    const data = annotation.getData();
    if (data.points.length < 1) return;

    const selectionBounds = this.selectionRect;
    let needsUpdate = false;
    const newPoints = [...data.points];

    // 对于矩形和箭头标注（有两个点）
    if (data.points.length >= 2) {
      // 确保所有点都在选择框内
      for (let i = 0; i < newPoints.length; i++) {
        const point = newPoints[i];

        if (point.x < selectionBounds.x) {
          newPoints[i] = { ...point, x: selectionBounds.x };
          needsUpdate = true;
        } else if (point.x > selectionBounds.x + selectionBounds.width) {
          newPoints[i] = {
            ...point,
            x: selectionBounds.x + selectionBounds.width
          };
          needsUpdate = true;
        }

        if (point.y < selectionBounds.y) {
          newPoints[i] = { ...point, y: selectionBounds.y };
          needsUpdate = true;
        } else if (point.y > selectionBounds.y + selectionBounds.height) {
          newPoints[i] = {
            ...point,
            y: selectionBounds.y + selectionBounds.height
          };
          needsUpdate = true;
        }
      }
    }

    // 对于多点标注（画笔、马赛克）
    if (data.points.length > 2) {
      for (let i = 0; i < newPoints.length; i++) {
        const point = newPoints[i];

        if (
          point.x < selectionBounds.x ||
          point.x > selectionBounds.x + selectionBounds.width ||
          point.y < selectionBounds.y ||
          point.y > selectionBounds.y + selectionBounds.height
        ) {
          // 移除超出边界的点
          newPoints.splice(i, 1);
          i--;
          needsUpdate = true;
        }
      }
    }

    if (needsUpdate) {
      annotation.updateData({ points: newPoints });
    }
  }

  // 更新鼠标样式
  private updateCursorForPosition(mousePos: Point): void {
    if (!canInteractWithAnnotations(this.currentTool)) {
      this.updateToolCursor(false);
      return;
    }

    if (!this.selectionRect) {
      this.updateCursor('crosshair');
      return;
    }

    const operationType = this.eventHandler.getOperationType(
      mousePos,
      this.currentTool,
      this.selectionRect,
      this.annotations
    );

    if (operationType === OperationType.TransformingAnnotation) {
      const annotation = this.eventHandler.getAnnotationAtPoint(
        mousePos,
        this.annotations
      );
      if (annotation instanceof RectangleAnnotation) {
        const handle = annotation.getControlPointAtPosition(mousePos);
        if (handle !== null) {
          this.updateCursor(annotation.getControlPointCursor(handle));
          return;
        }
      }
    }
    if (
      this.currentTool !== ToolType.Select &&
      operationType !== OperationType.MovingAnnotation &&
      operationType !== OperationType.ResizingAnnotationNW &&
      operationType !== OperationType.ResizingAnnotationSE
    ) {
      this.updateToolCursor(false);
      return;
    }

    const cursorMap: Record<string, string> = {
      [OperationType.Moving]: 'move',
      [OperationType.ResizingNW]: 'nw-resize',
      [OperationType.ResizingNE]: 'ne-resize',
      [OperationType.ResizingSW]: 'sw-resize',
      [OperationType.ResizingSE]: 'se-resize',
      [OperationType.ResizingN]: 'n-resize',
      [OperationType.ResizingS]: 's-resize',
      [OperationType.ResizingW]: 'w-resize',
      [OperationType.ResizingE]: 'e-resize',
      [OperationType.EditingAnnotation]: 'pointer',
      [OperationType.MovingAnnotation]: 'move',
      [OperationType.ResizingAnnotationNW]: 'nw-resize',
      [OperationType.ResizingAnnotationSE]: 'se-resize',
      [OperationType.Drawing]: 'crosshair'
    };

    const cursor = cursorMap[operationType] || 'default';
    this.updateCursor(cursor);
  }

  // 更新画布cursor样式
  private updateCursor(cursor: string): void {
    if (this.canvas.style.cursor !== cursor) {
      this.canvas.style.cursor = cursor;
    }
  }

  // 根据当前工具更新光标样式
  private updateToolCursor(refresh = true): void {
    if (!refresh) {
      this.updateCursor(this.toolCursor);
      return;
    }
    switch (this.currentTool) {
      case ToolType.Pen:
        this.updateCursor(this.createPenCursor(this.currentStyle.color));
        break;

      case ToolType.Mosaic:
        // 马赛克：圆形光标，显示实际笔刷覆盖范围。
        this.updateCursor(
          this.createCircleCursor(Math.max(this.mosaicSize * 3, 24), '#666')
        );
        break;

      case ToolType.ColorPicker:
        this.updateCursor(this.createColorPickerCursor());
        break;

      case ToolType.Rectangle:
      case ToolType.Ellipse:
      case ToolType.Line:
      case ToolType.Arrow:
      case ToolType.Marker:
        // 其他绘图工具：使用十字光标
        this.updateCursor('crosshair');
        break;

      case ToolType.Text:
        this.updateCursor('text');
        break;

      default:
        this.updateCursor('default');
    }
    this.toolCursor = this.canvas.style.cursor;
  }

  // 创建圆形光标（用于画笔和马赛克）
  private createCircleCursor(size: number, color: string = '#666'): string {
    const radius = Math.max(size / 2, 2);
    const diameter = radius * 2 + 4; // 加4像素的边距
    const center = diameter / 2;

    // 创建SVG光标
    const svg = `
      <svg width="${diameter}" height="${diameter}" xmlns="http://www.w3.org/2000/svg">
        <!-- 外圈：显示工具大小 -->
        <circle cx="${center}" cy="${center}" r="${radius}"
                fill="none" stroke="${color}" stroke-width="1.5" opacity="0.8"/>
        <!-- 中心点：精确定位 -->
        <circle cx="${center}" cy="${center}" r="1" fill="${color}" opacity="0.9"/>
      </svg>
    `;

    const encodedSvg = encodeURIComponent(svg);
    return `url('data:image/svg+xml;utf8,${encodedSvg}') ${center} ${center}, crosshair`;
  }

  private createPenCursor(color: string = '#ff4444'): string {
    const svg = `
      <svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <path d="M4 20l4.8-1.1L20.2 7.5a2.2 2.2 0 0 0 0-3.1l-.6-.6a2.2 2.2 0 0 0-3.1 0L5.1 15.2 4 20z"
              fill="white" stroke="#111827" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M14.8 5.5l3.7 3.7" stroke="#111827" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M5.1 15.2L8.8 18.9" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `;
    const encodedSvg = encodeURIComponent(svg);
    return `url('data:image/svg+xml;utf8,${encodedSvg}') 4 20, crosshair`;
  }

  private createColorPickerCursor(): string {
    const svg = `
      <svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <path d="M15.5 3.8a2.4 2.4 0 0 1 3.4 0l1.3 1.3a2.4 2.4 0 0 1 0 3.4l-9.4 9.4H7.4v-3.4l9.4-9.4z"
              fill="white" stroke="#111827" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M13.7 6.3l4 4" stroke="#111827" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M4 20h6" stroke="#4f46e5" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `;
    const encodedSvg = encodeURIComponent(svg);
    return `url('data:image/svg+xml;utf8,${encodedSvg}') 4 20, crosshair`;
  }

  // 绘制所有内容
  draw(): void {
    const previous = this.translationBounds;
    const current = this.selectionRect;
    if (
      previous &&
      (!current ||
        previous.x !== current.x ||
        previous.y !== current.y ||
        previous.width !== current.width ||
        previous.height !== current.height)
    ) {
      this.clearTranslationOverlay();
    }
    if (this.disposed) return;
    this.drawingEngine.clear();

    // 在完整背景图加载前，先绘制等待状态
    if (!this.backgroundImage) {
      this.drawPendingState();
    } else {
      // 绘制背景图像
      this.drawBackground();
    }

    // 【遮罩层】绘制选择区域外的半透明遮罩
    if (this.selectionRect && !this.dragStartPosition) {
      this.drawingEngine.drawMask(
        this.selectionRect,
        this.selectionCornerRadius
      );
    }

    // 绘制窗口吸附预览
    if (
      this.showSnapPreview &&
      this.getActiveSelectionCandidate() &&
      !this.selectionRect
    ) {
      this.drawSnapPreview();
    }

    // Active text and number fields are rendered in the DOM at their canvas positions.
    if (this.annotations.length > 0) {
      this.drawingEngine.drawAnnotations(
        this.annotations,
        this.selectionRect || undefined,
        this.editingAnnotation
      );
    }

    // 绘制当前正在创建的标注
    if (this.currentAnnotation) {
      this.drawingEngine.drawCurrentAnnotation(
        this.currentAnnotation,
        this.selectionRect || undefined
      );
    }

    if (this.currentAnnotation)
      this.drawingEngine.drawShapeDimensions(this.currentAnnotation.getData());

    // 绘制选择框
    if (this.selectionRect && !this.dragStartPosition) {
      this.drawingEngine.drawSelectionBox(
        this.selectionRect,
        this.showGuides,
        this.selectionCornerRadius
      );
    }

    // 绘制取色器UI
    if (this.colorPickerState.isActive && this.selectionRect) {
      this.drawingEngine.drawColorPicker(
        this.colorPickerState,
        this.selectionRect
      );
    }
  }

  // 绘制窗口吸附预览
  private drawSnapPreview(): void {
    const candidate = this.getActiveSelectionCandidate();
    if (!candidate) return;
    const { rect } = candidate;

    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();

    // 绘制半透明的高亮框
    ctx.strokeStyle = '#00a8ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.fillStyle = 'rgba(0, 168, 255, 0.1)';

    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

    ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);

    const hierarchyPosition =
      this.elementCandidateStabilizer.getHierarchyPosition();
    if (hierarchyPosition) {
      const label = i18n.global.t('screenshotTool.hierarchyHint', {
        current: hierarchyPosition.index + 1,
        total: hierarchyPosition.total
      });
      ctx.setLineDash([]);
      ctx.font = '12px "Microsoft YaHei", sans-serif';
      ctx.textBaseline = 'middle';
      const horizontalPadding = 7;
      const labelHeight = 24;
      const labelWidth =
        Math.ceil(ctx.measureText(label).width) + horizontalPadding * 2;
      const dpr = window.devicePixelRatio || 1;
      const canvasWidth = this.canvas.width / dpr;
      const canvasHeight = this.canvas.height / dpr;
      const labelX = Math.max(
        6,
        Math.min(rect.x, canvasWidth - labelWidth - 6)
      );
      const preferredY = rect.y - labelHeight - 6;
      const labelY = Math.max(
        6,
        Math.min(
          preferredY >= 6 ? preferredY : rect.y + 6,
          canvasHeight - labelHeight - 6
        )
      );

      ctx.fillStyle = 'rgba(20, 24, 31, 0.82)';
      ctx.fillRect(labelX, labelY, labelWidth, labelHeight);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, labelX + horizontalPadding, labelY + labelHeight / 2);
    }

    ctx.restore();
  }

  // 设置工具
  setTool(tool: ToolType): void {
    this.pickerComposite = undefined;
    this.currentTool = tool;
    this.clearSelection();

    // 仅在选择工具中显示选区控制点；不再绘制三分辅助线。
    this.showGuides = tool === ToolType.Select;

    // 管理取色器状态
    this.colorPickerState.isActive = tool === ToolType.ColorPicker;
    if (!this.colorPickerState.isActive) {
      // 重置取色器状态
      this.colorPickerState.isVisible = false;
      this.colorPickerState.colorInfo = undefined;
    }

    // 切换工具时清除翻译覆盖层
    if (tool !== ToolType.Translate && this.translationOverlay.isVisible) {
      this.clearTranslationOverlay();
    }

    // 重置窗口吸附状态
    this.snappedWindow = null;
    this.snappedElement = null;
    this.elementCandidateStabilizer.reset();
    this.elementHierarchySelectionLocked = false;
    this.elementHierarchyPointerAnchor = null;
    this.elementSelectionPointerOrigin = null;
    this.elementSelectionActivated = false;
    this.showSnapPreview = false;
    this.pendingSnapCandidate = null;
    this.cancelSmartDetection();
    this.dragStartPosition = null;

    // 【光标更新】切换工具时更新光标样式
    if (tool !== ToolType.Select) {
      this.updateToolCursor();
    }

    this.draw();
    this.onStateChange?.();
  }

  // 执行翻译（供外部调用）
  executeTranslation(): void {
    if (this.currentTool !== ToolType.Translate || !this.selectionRect) return;
    this.clearTranslationOverlay();
    this.translationBounds = { ...this.selectionRect };
    this.translationController = new AbortController();
    const overlay = this.translationOverlay;
    overlay.isVisible = overlay.isLoading = true;
    this.notifyTranslationChange();
    void this.performOcrTranslation(overlay, this.translationController.signal);
  }

  private notifyTranslationChange(): void {
    this.onStateChange?.();
  }

  // 开始创建标注
  startAnnotation(point: Point): void {
    if (!AnnotationFactory.isDrawingTool(this.currentTool)) {
      return;
    }

    // 如果是文字工具，直接触发文字输入
    if (this.currentTool === ToolType.Text) {
      this.startTextInput(point);
      return;
    }

    this.currentAnnotation = AnnotationFactory.createAnnotation(
      this.currentTool,
      point,
      this.currentStyle,
      {
        fontSize: this.textSize,
        markerNumber:
          this.currentTool === ToolType.Marker
            ? this.getNextMarkerNumber()
            : undefined,
        mosaicSize: this.mosaicSize,
        mosaicMode: this.mosaicMode
      }
    );
    this.clearSelection();
  }

  private getNextMarkerNumber(): number {
    return (
      this.annotations.reduce((maxNumber, annotation) => {
        if (annotation.getData().type !== ToolType.Marker) return maxNumber;
        return Math.max(maxNumber, annotation.getData().markerNumber || 0);
      }, 0) + 1
    );
  }

  // 更新当前标注
  updateCurrentAnnotation(point: Point): void {
    if (!this.currentAnnotation) {
      return;
    }

    const data = this.currentAnnotation.getData();

    switch (data.type) {
      case ToolType.Rectangle:
      case ToolType.Ellipse:
      case ToolType.Line:
      case ToolType.Arrow:
        // 两点图形只需要起点和终点
        point = constrainShapeEndPoint(
          data.type,
          data.points[0],
          point,
          this.isShiftPressed
        );
        if (data.points.length === 1) {
          // 如果只有起点，添加终点
          this.currentAnnotation.addPoint(point);
        } else {
          // 如果已有两个点，更新最后一个点
          this.currentAnnotation.updateLastPoint(point);
        }
        break;

      case ToolType.Pen:
        // 画笔工具：正常绘制，不做实时约束
        this.currentAnnotation.addPoint(point);
        break;

      case ToolType.Mosaic:
        // 马赛克需要添加所有点
        this.currentAnnotation.addPoint(point);
        break;
    }
  }

  // 完成标注创建
  finishAnnotation(): void {
    if (this.currentAnnotation) {
      const data = this.currentAnnotation.getData();

      // 画笔工具 + Shift键：智能识别并矫正
      if (
        data.type === ToolType.Pen &&
        this.isShiftPressed &&
        data.points.length >= 3
      ) {
        this.smartCorrectPenAnnotation();
      }

      const isValid = this.currentAnnotation.isValid();

      if (isValid) {
        this.pushAnnotationHistory();
        this.annotations.push(this.currentAnnotation);
        this.onStateChange?.();
      }
    }
    this.currentAnnotation = null;
  }

  // 智能识别并矫正画笔标注
  private smartCorrectPenAnnotation(): void {
    if (!this.currentAnnotation) return;

    const data = this.currentAnnotation.getData();
    const points = data.points;

    if (points.length < 3) return; // 至少需要3个点才进行识别

    // 计算边界
    let minX = points[0].x,
      maxX = points[0].x;
    let minY = points[0].y,
      maxY = points[0].y;

    points.forEach((p) => {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    });

    const width = maxX - minX;
    const height = maxY - minY;

    // 计算路径的总长度
    let pathLength = 0;
    for (let i = 1; i < points.length; i++) {
      // 使用工具函数计算距离
      pathLength += distance(points[i - 1], points[i]);
    }

    // 判断是否为直线（使用工具函数计算直线距离）
    const straightLineLength = distance(points[0], points[points.length - 1]);
    const straightness = straightLineLength / pathLength;
    const aspectRatio =
      Math.max(width, height) / Math.max(Math.min(width, height), 1);

    // 直线识别条件：直线度 > 0.85 或 宽高比 > 5
    if (straightness > 0.85 || aspectRatio > 5) {
      const startPoint = points[0];
      const endPoint = points[points.length - 1];
      this.currentAnnotation.updateData({ points: [startPoint, endPoint] });
      return;
    }

    // 如果不是直线，保持原始路径不变
  }

  // 撤销最后一个操作（标注或翻译）
  undoAnnotation(): void {
    if (this.annotationUndoStack.length === 0) {
      return;
    }

    this.annotationRedoStack.push(this.createHistorySnapshot());
    const previousSnapshot = this.annotationUndoStack.pop();
    if (!previousSnapshot) {
      return;
    }

    this.clearTranslationOverlay();
    this.restoreHistorySnapshot(previousSnapshot);
  }

  // 恢复最后一次撤销的操作
  redoAnnotation(): void {
    if (this.annotationRedoStack.length === 0) {
      return;
    }

    this.annotationUndoStack.push(this.createHistorySnapshot());
    const nextSnapshot = this.annotationRedoStack.pop();
    if (!nextSnapshot) {
      return;
    }

    this.clearTranslationOverlay();
    this.restoreHistorySnapshot(nextSnapshot);
  }

  // 删除选中的标注
  deleteSelectedAnnotation(): void {
    if (this.selectedAnnotation) {
      const index = this.annotations.findIndex(
        (a) => a.getData().id === this.selectedAnnotation!.getData().id
      );
      if (index !== -1) {
        this.pushAnnotationHistory();
        this.annotations.splice(index, 1);
        this.selectedAnnotation = null;
        this.draw();
        this.onStateChange?.();
      }
    }
  }

  // 清除所有选中状态
  clearSelection(): void {
    this.annotations.forEach((annotation) => {
      annotation.updateData({ selected: false, hovered: false });
    });
    this.selectedAnnotation = null;
  }

  // 创建文字标注
  createTextAnnotation(point: Point, text: string): void {
    if (!text.trim()) return;

    const textAnnotation = AnnotationFactory.createAnnotation(
      ToolType.Text,
      point,
      this.currentStyle,
      {
        text: text.trim(),
        fontSize: this.textSize
      }
    );

    if (textAnnotation && textAnnotation.isValid()) {
      this.pushAnnotationHistory();
      this.annotations.push(textAnnotation);
      this.draw();
      this.onStateChange?.();
    }
  }

  // 开始文字输入
  private startTextInput(
    point: Point,
    existingAnnotation?: BaseAnnotation
  ): void {
    this.onTextInputRequest?.(point, existingAnnotation);
  }

  // 截图并处理标注
  async processScreenshot(action: 'copy' | 'save'): Promise<void> {
    const canvas = this.composeSelection('image');
    await invoke(
      action === 'copy' ? 'copy_to_clipboard' : 'save_screenshot_to_file',
      {
        image: canvas.toDataURL('image/png')
      }
    );
  }

  private composeSelection(output: ScreenshotOutput): HTMLCanvasElement {
    if (!this.selectionRect || !this.backgroundImage) {
      throw new Error(i18n.global.t('screenshotTool.loading'));
    }
    return composeScreenshot(
      this.backgroundImage,
      this.selectionRect,
      window.devicePixelRatio || 1,
      this.annotations,
      this.selectionCornerRadius,
      output
    );
  }

  // 获取当前状态
  getState() {
    return {
      selectionRect: this.selectionRect,
      isFraming: !!this.dragStartPosition,
      backgroundError: this.backgroundError,
      annotations: this.annotations.map((a) => a.getData()),
      currentTool: this.currentTool,
      currentStyle: {
        ...this.currentStyle,
        opacity: this.currentStyle.opacity ?? 1
      },
      textSize: this.textSize,
      mosaicSize: this.mosaicSize,
      mosaicMode: this.mosaicMode,
      selectionCornerRadius: this.selectionCornerRadius,
      hasSelection: !!this.selectionRect,
      canUndo: this.annotationUndoStack.length > 0,
      nextMarkerNumber: this.getNextMarkerNumber(),
      targetPreference: this.targetPreference,
      hasAnnotations: this.annotations.length > 0,
      canRedo: this.annotationRedoStack.length > 0,
      selectedAnnotation: this.selectedAnnotation?.getData() || null,
      isDrawing: this.eventHandler.getDrawingState().isDrawing
    };
  }

  // 获取绘制状态
  getDrawingState(): boolean {
    return this.eventHandler.getDrawingState().isDrawing;
  }

  private persistToolPreferences(): void {
    saveToolPreferences({
      currentStyle: {
        ...this.currentStyle,
        opacity: this.currentStyle.opacity ?? 1
      },
      textSize: this.textSize,
      mosaicSize: this.mosaicSize,
      mosaicMode: this.mosaicMode,
      selectionCornerRadius: this.selectionCornerRadius
    });
  }

  // 更新样式
  updateStyle(updates: Partial<AnnotationStyle>): void {
    this.currentStyle = { ...this.currentStyle, ...updates };
    this.persistToolPreferences();
    // 如果当前工具是画笔且更新了颜色或线宽，需要更新光标
    if (
      this.currentTool === ToolType.Pen &&
      (updates.color || updates.lineWidth)
    ) {
      this.updateToolCursor();
    }
    this.onStateChange?.();
  }

  // 更新文字大小
  updateTextSize(size: number): void {
    this.textSize = size;
    this.persistToolPreferences();
    this.onStateChange?.();
  }

  // 更新马赛克大小
  updateMosaicMode(mode: 'solid' | 'pixelate'): void {
    this.mosaicMode = mode;
    this.persistToolPreferences();
    this.onStateChange?.();
  }

  updateMosaicSize(size: number): void {
    this.mosaicSize = size;
    this.persistToolPreferences();
    // 如果当前工具是马赛克，需要更新光标
    if (this.currentTool === ToolType.Mosaic) {
      this.updateToolCursor();
    }
    this.onStateChange?.();
  }

  updateSelectionCornerRadius(radius: number): void {
    if (!Number.isFinite(radius)) return;
    this.selectionCornerRadius = Math.max(0, Math.min(120, radius));
    this.persistToolPreferences();
    this.draw();
    this.onStateChange?.();
  }

  // 删除指定标注
  deleteAnnotation(annotation: BaseAnnotation): void {
    const index = this.annotations.findIndex((a) => a === annotation);
    if (index !== -1) {
      this.pushAnnotationHistory();
      this.annotations.splice(index, 1);
      if (this.selectedAnnotation === annotation) {
        this.selectedAnnotation = null;
      }
      if (this.editingAnnotation === annotation) {
        this.editingAnnotation = null;
      }
      this.draw();
      this.onStateChange?.();
    }
  }

  // 更新文字或序号标记的说明内容
  updateTextAnnotation(
    annotation: BaseAnnotation,
    text: string,
    number?: number
  ): void {
    if (
      annotation.getData().type === ToolType.Text ||
      annotation.getData().type === ToolType.Marker
    ) {
      const data = annotation.getData();
      const markerNumber =
        data.type === ToolType.Marker &&
        number !== undefined &&
        Number.isSafeInteger(number) &&
        number > 0
          ? number
          : data.markerNumber;
      if (data.text === text && data.markerNumber === markerNumber) {
        this.clearEditingAnnotation();
        return;
      }

      this.pushAnnotationHistory();
      annotation.updateData({ text, markerNumber });
      this.editingAnnotation = null;
      this.draw();
      this.onStateChange?.();
    }
  }

  // 设置正在编辑的文字注释
  setEditingAnnotation(annotation: BaseAnnotation | null): void {
    if (this.editingAnnotation === annotation) return;
    this.editingAnnotation = annotation;
    this.draw();
  }

  // 清除编辑状态
  clearEditingAnnotation(): void {
    this.setEditingAnnotation(null);
  }

  async createPinWindow(): Promise<void> {
    return this.createPinLikeWindow('pin');
  }

  async createOcrPinWindow(): Promise<void> {
    return this.createPinLikeWindow('ocr');
  }

  // 创建贴图/文字识别复用窗口
  private async createPinLikeWindow(mode: 'pin' | 'ocr'): Promise<void> {
    if (!this.selectionRect) return;

    try {
      // 1. 获取当前选区的截图数据
      const { x, y, width, height } = this.selectionRect;

      const finalImage = this.composeSelection(
        mode === 'ocr' ? 'recognition' : 'image'
      ).toDataURL('image/png');

      const [windowInfo, monitor] = await Promise.all([
        invoke<{ x: number; y: number; scale: number }>('get_window_info'),
        mode === 'ocr' ? currentMonitor().catch(() => null) : null
      ]);
      const scale = windowInfo?.scale || 1;

      // 计算实际屏幕坐标（用于贴图窗口定位）
      const screenX = Math.round(windowInfo.x + x * scale);
      const screenWidth = Math.round(width * scale);
      const screenHeight = Math.round(height * scale);
      const screen = {
        x: windowInfo.x,
        y: windowInfo.y,
        width: Math.round(window.innerWidth * scale),
        height: Math.round(window.innerHeight * scale)
      };
      let windowBounds: Rect;
      if (mode === 'pin') {
        const screenY = Math.round(windowInfo.y + y * scale);
        windowBounds = getPinWindowBounds(
          { x: screenX, y: screenY, width: screenWidth, height: screenHeight },
          screen,
          scale
        );
      } else {
        const workArea = monitor?.workArea;
        const area = workArea
          ? {
              x: workArea.position.x,
              y: workArea.position.y,
              width: workArea.size.width,
              height: workArea.size.height
            }
          : screen;
        const width = Math.min(
          Math.max(screenWidth, Math.round(760 * scale)),
          area.width
        );
        const height = Math.min(
          Math.max(screenHeight, Math.round(520 * scale)),
          area.height
        );
        const expandedX = Math.round(
          screenX - Math.max(0, width - screenWidth) / 2
        );
        windowBounds = {
          x: Math.max(area.x, Math.min(expandedX, area.x + area.width - width)),
          y: area.y + Math.round((area.height - height) / 2),
          width,
          height
        };
      }

      // 4. 创建贴图窗口
      await invoke('create_pin_window', {
        mode,
        imageData: finalImage,
        ...windowBounds
      });
    } catch (error) {
      logger.error(
        `[截图] 创建${mode === 'ocr' ? '文字识别' : '贴图'}窗口失败`,
        error
      );
      throw error;
    }
  }

  private async copyPickedColor(info: ColorInfo): Promise<void> {
    if (!this.onColorPicked) return;
    try {
      await this.onColorPicked(info, this.colorPickerState.showFormat);
      this.colorPickerState.isCopied = true;
      clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => {
        this.colorPickerState.isCopied = false;
        this.draw();
      }, 1000);
      this.draw();
    } catch {
      this.colorPickerState.isCopied = false;
      this.draw();
    }
  }

  private async handleColorPicking(mousePos: Point): Promise<void> {
    try {
      await this.updateColorPreview(mousePos);
    } catch {
      this.colorPickerState.colorInfo = undefined;
      this.draw();
      return;
    }
    const info = this.colorPickerState.colorInfo;
    if (
      info &&
      info.position.x === mousePos.x &&
      info.position.y === mousePos.y
    )
      await this.copyPickedColor(info);
  }

  private async updateColorPreview(mousePos: Point): Promise<void> {
    if (!this.selectionRect || !this.backgroundImage) return;
    const size = this.colorPickerState.zoomFactor;
    const half = Math.floor(size / 2);
    const dpr = window.devicePixelRatio || 1;
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      this.backgroundImage,
      half - Math.floor(mousePos.x * dpr),
      half - Math.floor(mousePos.y * dpr)
    );
    if (this.annotations.length) {
      this.pickerComposite ??= this.composeSelection('image');
      ctx.drawImage(
        this.pickerComposite,
        half +
          Math.round(this.selectionRect.x * dpr) -
          Math.floor(mousePos.x * dpr),
        half +
          Math.round(this.selectionRect.y * dpr) -
          Math.floor(mousePos.y * dpr)
      );
    }
    const [r, g, b] = ctx.getImageData(half, half, 1, 1).data;
    const bitmap = canvas.transferToImageBitmap();
    this.colorPickerState.previewImage?.close();
    this.colorPickerState.previewImage = bitmap;
    this.colorPickerState.colorInfo = {
      rgb: { r, g, b },
      hex: this.rgbToHex(r, g, b),
      position: mousePos
    };
    this.draw();
  }

  // 节流版本的颜色预览更新
  private throttledUpdateColorPreview(mousePos: Point): void {
    const now = Date.now();
    if (now - this.lastThrottledTimestamp < this.throttleInterval) {
      return;
    }
    this.lastThrottledTimestamp = now;

    // 使用requestAnimationFrame优化渲染性能
    if (this.throttleTimer) {
      cancelAnimationFrame(this.throttleTimer);
    }
    this.throttleTimer = requestAnimationFrame(() => {
      this.updateColorPreview(mousePos).catch(() => {
        this.colorPickerState.colorInfo = undefined;
        this.draw();
      });
      this.throttleTimer = null;
    });
  }

  // RGB 转 HEX
  private rgbToHex(r: number, g: number, b: number): string {
    const toHex = (n: number) => {
      const hex = Math.max(0, Math.min(255, Math.round(n))).toString(16);
      return hex.length === 1 ? '0' + hex : hex;
    };
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
  }

  // ==================== OCR翻译功能 ====================

  private async performOcrTranslation(
    overlay: TranslationOverlay,
    signal: AbortSignal
  ): Promise<void> {
    let stage = 'recognition';
    try {
      // Freeze pixels before any asynchronous model or capability lookup.
      const canvas = this.composeSelection('recognition');
      const dpr = window.devicePixelRatio || 1;
      const local = overlay.engine === 'local-ai';
      await requireScreenshotPlugin(local ? 'local-ai' : 'translation');
      signal.throwIfAborted();

      let result: PageOcrResult;
      try {
        const { recognizePageFromCanvas } = await LazyLoader.loadOCR();
        signal.throwIfAborted();
        result = await recognizePageFromCanvas(canvas, signal);
      } catch (error) {
        signal.throwIfAborted();
        if (!local) throw error;
        result = { blocks: [], full_text: '' };
      }
      if (local && !result.full_text.trim() && !result.blocks.length) {
        const transcript = await recognizeImageWithLocalAi(
          canvas.toDataURL('image/png'),
          'auto',
          signal
        );
        result = { blocks: [], full_text: transcript.text };
      }
      signal.throwIfAborted();
      const positioned = result.blocks.filter(
        (block) => block.width > 0 && block.height > 0
      );
      const columns: PageColumn[] = result.region
        ? groupPageColumns(positioned, result.region)
        : [{ name: 'article', blocks: positioned }];
      overlay.sourceBlocks = columns
        .flatMap((column) => sortOcrTextBlocksByReadingOrder(column.blocks))
        .map((block) => this.toDisplayBlock(block, dpr));
      // Preserve the full transcript if only some of its lines have reliable boxes.
      const entries: TranslationParagraph[] =
        positioned.length && positioned.length === result.blocks.length
          ? columns.flatMap(({ name, blocks }) =>
              reflowOcrBlocks(
                blocks,
                name === 'article' ? {} : { mode: 'rows' }
              )
            )
          : this.transcriptParagraphs(result.full_text, positioned);
      if (!entries.length)
        throw new Error(i18n.global.t('pin.noTextRecognized'));
      overlay.paragraphs = entries;
      if (positioned.length) {
        try {
          this.layoutTranslation = createTranslationLayout(
            canvas,
            positioned,
            dpr
          );
        } catch (error) {
          // Presentation is optional when the WebView cannot read back pixels.
          logger.debug('[截图] 无法采样翻译区域背景', error);
        }
      }
      canvas.width = canvas.height = 0;
      for (const paragraph of entries) paragraph.translationStatus = 'pending';
      this.notifyTranslationChange();
      stage = 'translation';
      await this.runTranslationQueue(overlay, signal);
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      overlay.errorMessage = this.getOcrTranslationErrorMessage(message);
      logger.error('[截图翻译] 处理失败', {
        engine: overlay.engine,
        stage,
        code: message.match(
          /^(?:RAPIDOCR|AI_OCR|OCR|OPTIONAL_PLUGIN)_[A-Z_]+/
        )?.[0]
      });
    } finally {
      if (!signal.aborted) {
        overlay.isLoading = false;
        this.notifyTranslationChange();
      }
    }
  }

  private async runTranslationQueue(
    overlay: TranslationOverlay,
    signal: AbortSignal
  ): Promise<void> {
    const paragraphs = overlay.paragraphs;
    if (!paragraphs) return;
    await translateParagraphs(
      paragraphs,
      overlay.engine,
      this.targetPreference,
      this.offlineModelActivated,
      signal
    );
    signal.throwIfAborted();
    for (const paragraph of paragraphs) {
      if (
        paragraph.preview === undefined &&
        paragraph.translationStatus === 'translated'
      )
        paragraph.preview = this.layoutTranslation?.(paragraph) ?? null;
    }
    overlay.partialFailureCount = paragraphs.filter(
      (paragraph) => paragraph.translationStatus === 'failed'
    ).length;
    if (overlay.partialFailureCount === paragraphs.length) {
      overlay.errorMessage = paragraphs[0].translationError;
      logger.error('[截图翻译] 翻译引擎未返回可用译文', {
        engine: overlay.engine,
        failedParagraphs: overlay.partialFailureCount
      });
    } else if (
      paragraphs.some(
        (paragraph) => paragraph.translationStatus === 'translated'
      ) &&
      !paragraphs.some((paragraph) => paragraph.preview?.lines.length)
    ) {
      logger.error('[截图翻译] 译文无法定位', {
        engine: overlay.engine,
        sourceBoxes: overlay.sourceBlocks?.length ?? 0,
        paragraphs: paragraphs.length
      });
    }
  }

  async retryFailedTranslation(): Promise<void> {
    const overlay = this.translationOverlay;
    const signal = this.translationController?.signal;
    if (
      !signal ||
      signal.aborted ||
      overlay.isLoading ||
      !overlay.partialFailureCount
    )
      return;
    for (const paragraph of overlay.paragraphs || []) {
      if (paragraph.translationStatus !== 'failed') continue;
      paragraph.translationStatus = 'pending';
      paragraph.translationError = undefined;
    }
    overlay.errorMessage = undefined;
    overlay.partialFailureCount = 0;
    overlay.isLoading = true;
    this.notifyTranslationChange();
    try {
      await this.runTranslationQueue(overlay, signal);
    } catch (error) {
      if (!signal.aborted)
        overlay.errorMessage = this.getOcrTranslationErrorMessage(
          String(error)
        );
    } finally {
      if (!signal.aborted) {
        overlay.isLoading = false;
        this.notifyTranslationChange();
      }
    }
  }

  private getOcrTranslationErrorMessage(message: string): string {
    const capabilityError = screenshotCapabilityError(message);
    if (capabilityError) return capabilityError;
    if (message.includes('OCR_RECOGNITION_LOW_QUALITY')) {
      return i18n.global.t('screenshotTool.ocrLowQuality');
    }

    if (message.includes('AI_OCR_VISION_MODEL_UNAVAILABLE')) {
      return i18n.global.t('screenshotTool.visionModelRequired');
    }

    if (message.includes('RAPIDOCR_UNAVAILABLE')) {
      return `${i18n.global.t('screenshotTool.ocrUnavailable')} ${i18n.global.t('plugins.screenshot.ocrInstallHint')}`;
    }

    return message
      ? message.slice(0, 80)
      : i18n.global.t('screenshotTool.ocrTranslationFailed');
  }

  private transcriptParagraphs(
    text: string,
    positioned: OcrTextBlock[]
  ): TranslationParagraph[] {
    const sections = transcriptSections(text);
    // Only attach a partially positioned transcript to an unambiguous exact match.
    const unique = new Map<string, OcrTextBlock | null>();
    for (const block of positioned) {
      const key = block.text.trim();
      unique.set(key, unique.has(key) ? null : block);
    }
    const seen = new Set<string>();
    for (const section of sections) {
      const key = section.text.trim();
      if (seen.has(key)) unique.delete(key);
      seen.add(key);
    }
    return sections.map(({ type, text }) => {
      const match = unique.get(text.trim());
      return {
        text,
        blocks: match ? [match] : [],
        isCodeBlock: type === 'code'
      };
    });
  }

  private toDisplayBlock(block: OcrTextBlock, dpr: number): OcrTextBlock {
    return {
      ...block,
      x: block.x / dpr,
      y: block.y / dpr,
      width: block.width / dpr,
      height: block.height / dpr,
      fontSize: block.fontSize / dpr,
      lineHeight: block.lineHeight / dpr
    };
  }

  clearTranslationOverlay(): void {
    this.translationController?.abort();
    this.translationController = undefined;
    this.layoutTranslation = undefined;
    this.translationBounds = undefined;
    this.translationOverlay = {
      isVisible: false,
      isLoading: false,
      engine: this.translationOverlay.engine
    };
    this.notifyTranslationChange();
  }

  setTranslationTarget(target: ScreenshotTranslationTarget): void {
    if (this.targetPreference === target) return;
    this.targetPreference = target;
    saveScreenshotTranslationTarget(target);
    this.clearTranslationOverlay();
  }

  // 获取翻译状态
  getTranslationState(): TranslationOverlay {
    return this.translationOverlay;
  }

  // 设置翻译引擎
  setTranslationEngine(
    engine: 'google' | 'bing' | 'offline' | 'local-ai'
  ): void {
    if (engine !== this.translationOverlay.engine)
      this.clearTranslationOverlay();
    this.translationOverlay.engine = engine;
    this.onStateChange?.();
  }

  // 设置离线模型激活状态
  setOfflineModelActivated(activated: boolean): void {
    this.offlineModelActivated = activated;
  }

  // 处理键盘事件
  handleKeyDown(event: KeyboardEvent): boolean {
    if (
      event.key === 'Tab' &&
      this.currentTool === ToolType.Select &&
      !this.selectionRect
    ) {
      return this.cycleElementHierarchy(event.shiftKey ? -1 : 1);
    }

    if (!this.colorPickerState.isActive) return false;

    switch (event.key.toLowerCase()) {
      case 'q':
        // 直接使用当前预览的颜色信息进行复制
        if (this.colorPickerState.colorInfo) {
          void this.copyPickedColor(this.colorPickerState.colorInfo);
        }
        return true;

      case 'shift':
        // Shift键：切换显示格式
        this.colorPickerState.showFormat =
          this.colorPickerState.showFormat === 'hex' ? 'rgb' : 'hex';
        this.draw();
        return true;

      default:
        return false;
    }
  }

  // 销毁
  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.resizeCanvas);
    if (this.pickerComposite)
      this.pickerComposite.width = this.pickerComposite.height = 0;
    this.pickerComposite = undefined;
    MosaicAnnotation.releaseCanvas();
    this.translationController?.abort();
    this.translationBounds = undefined;
    clearTimeout(this.copiedTimer);

    // 清理节流定时器
    if (this.throttleTimer) {
      cancelAnimationFrame(this.throttleTimer);
      this.throttleTimer = null;
    }
    this.cancelSmartDetection();
    if (this.selectionFrame != null) cancelAnimationFrame(this.selectionFrame);

    if (this.backgroundImage) this.releaseFrozenFrame(this.backgroundImage);
    this.backgroundImage = null;
    this.visualElementDetector?.close();
    this.visualElementDetector = null;

    // 清理标注数组
    this.annotations.forEach((annotation) => {
      // 如果标注有清理方法，调用它
      if (typeof (annotation as any).destroy === 'function') {
        (annotation as any).destroy();
      }
    });
    this.annotations = [];
    this.annotationUndoStack = [];
    this.annotationRedoStack = [];
    this.pendingDragSnapshot = null;
    this.pendingResizeSnapshot = null;
    this.currentAnnotation = null;
    this.selectedAnnotation = null;
    this.draggedAnnotation = null;
    this.resizingAnnotation = null;
    this.editingAnnotation = null;

    // 清理选择框
    this.selectionRect = null;

    // 清理拖拽状态
    this.dragStartPoint = null;
    this.resizeStartBounds = null;
    this.resizeOperation = null;
    this.pendingSnapCandidate = null;
    this.dragStartPosition = null;
    this.snappedWindow = null;
    this.snappedElement = null;
    this.elementCandidateStabilizer.reset();
    this.elementHierarchySelectionLocked = false;
    this.elementHierarchyPointerAnchor = null;

    // 清理窗口信息
    this.allWindows = [];

    // 清理翻译覆盖层
    this.layoutTranslation = undefined;
    this.translationOverlay.sourceBlocks = undefined;
    this.translationOverlay.paragraphs = undefined;
    this.translationOverlay.isVisible = false;
    this.translationOverlay.isLoading = false;

    // 清理取色器状态
    if (this.colorPickerState.previewImage) {
      this.colorPickerState.previewImage.close?.(); // 释放ImageBitmap
      this.colorPickerState.previewImage = undefined;
    }
    this.colorPickerState.isActive = false;
    this.colorPickerState.isVisible = false;
    this.colorPickerState.isCopied = false;
    this.colorPickerState.colorInfo = undefined;

    // 清理事件处理器
    this.eventHandler.unbind();

    // 清理鼠标事件监听器
    this.canvas.removeEventListener('mousedown', this.mouseDownHandler);
    this.canvas.removeEventListener('mousemove', this.mouseMoveHandler);
    this.canvas.removeEventListener('mouseup', this.mouseUpHandler);
    this.canvas.removeEventListener('wheel', this.wheelHandler);
    this.canvas.removeEventListener('dblclick', this.doubleClickHandler);

    // 清理键盘事件监听器
    window.removeEventListener('keydown', this.keyDownHandler);
    window.removeEventListener('keyup', this.keyUpHandler);

    // 清理回调函数引用
    this.onStateChange = undefined;
    this.onTextInputRequest = undefined;
    this.onColorPicked = undefined;

    this.canvas.width = this.canvas.height = 0;
  }
}
