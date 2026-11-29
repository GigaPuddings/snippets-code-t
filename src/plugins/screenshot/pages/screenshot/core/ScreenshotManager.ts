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
import { CanvasPool } from './CanvasPool';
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
  SampledColor,
  OverlayStyle,
  AnnotationData,
  SelectionCandidate
} from './types';
import { invoke } from '@tauri-apps/api/core';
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
  sortOcrTextBlocksByReadingOrder,
  type OcrResult
} from '../../../utils/ocr';
import { detectTranslationLanguage } from '@/utils/text';
import {
  getScreenshotTranslationTarget,
  saveScreenshotTranslationTarget,
  resolveScreenshotTarget,
  type ScreenshotTranslationTarget
} from '../../../utils/translationLanguages';
import { composeScreenshot, type ScreenshotOutput } from './composeScreenshot';
import { translateParagraphs } from './translateParagraphs';
import {
  constrainShapeEndPoint,
  distance,
  rectFromPoints
} from '../utils/geometry';
import { reflowOcrBlocks, type ParagraphBlock } from './OcrLayoutReflow';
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
    blocks: [],
    isVisible: false,
    isLoading: false,
    sourceLanguage: 'auto',
    targetLanguage: 'zh',
    engine: 'bing' // 默认值，实际值由组件初始化时从后端获取并设置
  };

  // 离线模型后端激活状态
  private offlineModelActivated = false;

  // Canvas 池
  private canvasPool = CanvasPool.getInstance();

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

  // Render translated pixels only for an explicit translated-image export.
  private drawTranslationOverlay(ctx: CanvasRenderingContext2D): void {
    if (!this.selectionRect) return;

    ctx.save();

    const { x, y, width, height } = this.selectionRect;
    const padding = 8;

    // Loading and errors live in the accessible toolbar. Leave the original
    // selection readable until there are positioned results to paint.
    if (
      !this.translationOverlay.blocks.length ||
      this.translationOverlay.errorMessage
    ) {
      ctx.restore();
      return;
    }

    // 1. 采样整个选区的背景颜色
    const sampleRect: Rect = { x, y, width, height };
    const sampledColor = (this.translationOverlay.backgroundSample ??=
      this.sampleRegionColor(sampleRect));

    // 2. 计算统一的背景色和文字色
    const isDarkBackground = sampledColor.brightness < 128;
    let backgroundColor: string;
    let textColor: string;

    if (isDarkBackground) {
      const bgR = Math.max(0, Math.round(sampledColor.r * 0.1));
      const bgG = Math.max(0, Math.round(sampledColor.g * 0.1));
      const bgB = Math.max(0, Math.round(sampledColor.b * 0.1));
      backgroundColor = `rgba(${bgR}, ${bgG}, ${bgB}, 0.95)`;
      textColor = 'rgba(255, 255, 255, 0.9)';
    } else {
      const bgR = Math.min(
        255,
        Math.round(sampledColor.r + (255 - sampledColor.r) * 0.95)
      );
      const bgG = Math.min(
        255,
        Math.round(sampledColor.g + (255 - sampledColor.g) * 0.95)
      );
      const bgB = Math.min(
        255,
        Math.round(sampledColor.b + (255 - sampledColor.b) * 0.95)
      );
      backgroundColor = `rgba(${bgR}, ${bgG}, ${bgB}, 0.95)`;
      textColor = 'rgba(0, 0, 0, 0.85)';
    }

    // 3. 绘制统一的背景覆盖整个选区
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(x, y, width, height);

    // 4. 按语义段落渲染翻译文本，使用段落覆盖区域和原文字体大小
    ctx.fillStyle = textColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    const renderBlocks = this.translationOverlay.paragraphBlocks?.length
      ? this.translationOverlay.paragraphBlocks.filter(
          (p) => p.translationStatus !== 'pending'
        )
      : this.translationOverlay.blocks.map(
          (block): ParagraphBlock => ({
            text: block.text,
            translatedText: block.translatedText,
            blocks: [block],
            bbox: {
              x: block.x,
              y: block.y,
              width: block.width,
              height: block.height
            },
            isCodeBlock: block.isCodeBlock,
            isStructuredBlock: false,
            fontSize: block.fontSize,
            lineHeight: block.lineHeight,
            angle: block.angle
          })
        );

    const structuredBlocks = renderBlocks.filter(
      (block) => block.isStructuredBlock
    );
    const naturalBlocks = renderBlocks.filter(
      (block) => !block.isStructuredBlock
    );

    if (naturalBlocks.length > 0) {
      this.drawFlowedTranslationBlocks(
        ctx,
        naturalBlocks,
        x,
        y,
        padding,
        width,
        height
      );
    }

    for (const block of structuredBlocks) {
      this.drawStructuredTranslationBlock(
        ctx,
        block,
        x,
        y,
        padding,
        width,
        height
      );
    }

    ctx.restore();
  }

  private drawFlowedTranslationBlocks(
    ctx: CanvasRenderingContext2D,
    paragraphs: ParagraphBlock[],
    selectionX: number,
    selectionY: number,
    padding: number,
    selectionWidth: number,
    selectionHeight: number
  ): void {
    const visibleParagraphs = [...paragraphs]
      .filter((paragraph) =>
        (paragraph.translatedText || paragraph.text).trim()
      )
      .sort((a, b) => {
        const yDiff = a.bbox.y - b.bbox.y;
        return Math.abs(yDiff) > 4 ? yDiff : a.bbox.x - b.bbox.x;
      });

    if (visibleParagraphs.length === 0) {
      return;
    }

    const availableHeight = Math.max(24, selectionHeight - padding * 2);
    const selectionRightPadding = padding;

    const buildLayouts = (
      scale: number,
      forceFullWidth: boolean,
      compact: boolean
    ) => {
      return visibleParagraphs.map((paragraph) => {
        const text = (paragraph.translatedText || paragraph.text).trim();
        const baseFontSize = Math.max(
          12,
          Math.min(paragraph.fontSize || 16, 48)
        );
        const fontSize = Math.max(8, Math.round(baseFontSize * scale));
        const fontFamily = paragraph.isCodeBlock
          ? '"Consolas", "Monaco", monospace'
          : '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", sans-serif';
        const originalInset = Math.max(
          padding,
          Math.min(paragraph.bbox.x + padding, selectionWidth * 0.38)
        );
        const leftInset = forceFullWidth ? padding : originalInset;
        const maxWidth = Math.max(
          48,
          selectionWidth - leftInset - selectionRightPadding
        );
        const rawLineHeight = paragraph.lineHeight || fontSize * 1.35;
        const lineHeight = Math.max(
          fontSize * (compact ? 1.04 : 1.14),
          Math.min(rawLineHeight * scale, fontSize * (compact ? 1.18 : 1.42))
        );

        ctx.font = `${fontSize}px ${fontFamily}`;
        return {
          text,
          fontSize,
          fontFamily,
          lineHeight,
          paragraphGap: compact
            ? Math.max(1, lineHeight * 0.16)
            : Math.max(3, lineHeight * 0.35),
          x: selectionX + leftInset,
          lines: this.wrapTextToLines(ctx, text, maxWidth)
        };
      });
    };

    const getLayoutHeight = (
      layouts: ReturnType<typeof buildLayouts>
    ): number => {
      return layouts.reduce((height, layout, index) => {
        const gap = index === layouts.length - 1 ? 0 : layout.paragraphGap;
        return height + layout.lines.length * layout.lineHeight + gap;
      }, 0);
    };

    let layouts = buildLayouts(1, false, false);
    let layoutHeight = getLayoutHeight(layouts);

    if (layoutHeight > availableHeight) {
      const fitScale = Math.max(0.56, availableHeight / layoutHeight);
      layouts = buildLayouts(fitScale, false, false);
      layoutHeight = getLayoutHeight(layouts);
    }

    if (layoutHeight > availableHeight) {
      layouts = buildLayouts(1, true, false);
      layoutHeight = getLayoutHeight(layouts);
    }

    if (layoutHeight > availableHeight) {
      const fitScale = Math.max(0.38, (availableHeight / layoutHeight) * 0.96);
      layouts = buildLayouts(fitScale, true, true);
      layoutHeight = getLayoutHeight(layouts);
    }

    if (layoutHeight > availableHeight) {
      const fitScale = Math.max(0.3, (availableHeight / layoutHeight) * 0.94);
      layouts = buildLayouts(fitScale, true, true);
      layoutHeight = getLayoutHeight(layouts);
    }

    const firstSourceY = Math.min(
      ...visibleParagraphs.map((paragraph) => paragraph.bbox.y)
    );
    const sourceStartY =
      selectionY +
      Math.max(padding, Math.min(firstSourceY, selectionHeight - padding));
    const bottomLimit = selectionY + selectionHeight - padding;
    let currentY =
      sourceStartY + layoutHeight > bottomLimit
        ? selectionY + padding
        : sourceStartY;

    for (const layout of layouts) {
      ctx.font = `${layout.fontSize}px ${layout.fontFamily}`;
      for (const line of layout.lines) {
        ctx.fillText(line, layout.x, currentY);
        currentY += layout.lineHeight;
      }
      currentY += layout.paragraphGap;
    }
  }

  private drawStructuredTranslationBlock(
    ctx: CanvasRenderingContext2D,
    paragraph: ParagraphBlock,
    selectionX: number,
    selectionY: number,
    padding: number,
    selectionWidth: number,
    selectionHeight: number
  ): void {
    const sortedBlocks = [...paragraph.blocks].sort((a, b) => a.x - b.x);
    const fontSize = Math.max(12, Math.min(paragraph.fontSize || 14, 32));
    const lineHeight = paragraph.lineHeight || fontSize * 1.35;
    ctx.font = `${fontSize}px "Consolas", "Monaco", monospace`;

    for (const sourceBlock of sortedBlocks) {
      const text = sourceBlock.translatedText || sourceBlock.text;
      if (!text.trim()) continue;

      const blockX = selectionX + sourceBlock.x + Math.min(4, padding);
      const blockY = selectionY + sourceBlock.y;
      const nextColumn = sortedBlocks.find((item) => item.x > sourceBlock.x);
      const maxWidth = nextColumn
        ? Math.max(sourceBlock.width, nextColumn.x - sourceBlock.x - 8)
        : Math.max(sourceBlock.width, selectionWidth - sourceBlock.x - padding);
      const lines = this.wrapTextToLines(ctx, text.trim(), maxWidth);
      let currentY = blockY;

      for (const line of lines) {
        if (currentY + fontSize > selectionY + selectionHeight) break;
        ctx.fillText(line, blockX, currentY);
        currentY += lineHeight;
      }
    }
  }

  /**
   * 将文字按宽度换行，返回行数组
   */
  private wrapTextToLines(
    ctx: CanvasRenderingContext2D,
    text: string,
    maxWidth: number
  ): string[] {
    const normalizedText = text.replace(/\s+/g, ' ').trim();
    if (!normalizedText) {
      return [];
    }

    const lines: string[] = [];
    const tokens = /\s/.test(normalizedText)
      ? normalizedText.split(/(\s+)/).filter((token) => token.length > 0)
      : Array.from(normalizedText);
    let line = '';

    const pushLongToken = (token: string) => {
      let chunk = '';
      for (const char of Array.from(token)) {
        const testChunk = chunk + char;
        if (ctx.measureText(testChunk).width > maxWidth && chunk !== '') {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk = testChunk;
        }
      }

      line = chunk;
    };

    for (const token of tokens) {
      const isWhitespace = /^\s+$/.test(token);
      const normalizedToken = isWhitespace ? ' ' : token;
      const testLine = line + normalizedToken;

      if (ctx.measureText(testLine).width <= maxWidth) {
        line = testLine;
        continue;
      }

      if (line.trim()) {
        lines.push(line.trimEnd());
        line = '';
      }

      if (isWhitespace) {
        continue;
      }

      if (ctx.measureText(normalizedToken).width > maxWidth) {
        pushLongToken(normalizedToken);
      } else {
        line = normalizedToken;
      }
    }

    if (line.trim()) {
      lines.push(line.trimEnd());
    }

    return lines;
  }

  /**
   * 从背景图像采样指定区域的平均颜色
   * @param rect 采样区域（相对于canvas的坐标）
   * @param sampleSize 采样点数量（默认16）
   * @returns 采样得到的颜色信息，包含RGB值和亮度值
   */
  public sampleRegionColor(rect: Rect, sampleSize: number = 16): SampledColor {
    // 默认返回值（白色背景）
    const defaultColor: SampledColor = {
      r: 255,
      g: 255,
      b: 255,
      brightness: 255
    };

    if (!this.backgroundImage) {
      return defaultColor;
    }

    // 从 Canvas 池获取临时 canvas
    const dpr = window.devicePixelRatio || 1;
    const physicalWidth = Math.max(1, Math.ceil(Math.sqrt(sampleSize)) * 2);
    const physicalHeight = physicalWidth;

    const tempCanvas = this.canvasPool.acquire(physicalWidth, physicalHeight);
    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) {
      this.canvasPool.release(tempCanvas);
      return defaultColor;
    }

    // 计算背景图像中对应的区域
    // 背景图像是全屏截图，需要根据canvas位置计算
    const bgWidth = this.backgroundImage.width;
    const bgHeight = this.backgroundImage.height;
    const canvasWidth = this.canvas.width / dpr;
    const canvasHeight = this.canvas.height / dpr;

    // 计算缩放比例
    const scaleX = bgWidth / canvasWidth;
    const scaleY = bgHeight / canvasHeight;

    // 计算在背景图像中的源区域
    const srcX = rect.x * scaleX;
    const srcY = rect.y * scaleY;
    const srcWidth = rect.width * scaleX;
    const srcHeight = rect.height * scaleY;

    // 绘制背景图像的对应区域到临时canvas
    try {
      tempCtx.drawImage(
        this.backgroundImage,
        srcX,
        srcY,
        srcWidth,
        srcHeight,
        0,
        0,
        physicalWidth,
        physicalHeight
      );
    } catch (error) {
      logger.error('[截图] 采样区域绘制失败', error);
      this.canvasPool.release(tempCanvas);
      return defaultColor;
    }

    // 获取像素数据
    let imageData: ImageData;
    try {
      imageData = tempCtx.getImageData(0, 0, physicalWidth, physicalHeight);
    } catch (error) {
      logger.error('[截图] 获取像素数据失败', error);
      this.canvasPool.release(tempCanvas);
      return defaultColor;
    }

    const data = imageData.data;

    // 计算采样点的位置（均匀分布在区域内）
    // 使用 4x4 网格采样（共16个点）
    const gridSize = Math.ceil(Math.sqrt(sampleSize));
    const stepX = physicalWidth / (gridSize + 1);
    const stepY = physicalHeight / (gridSize + 1);

    let totalR = 0;
    let totalG = 0;
    let totalB = 0;
    let sampleCount = 0;

    for (let row = 1; row <= gridSize; row++) {
      for (let col = 1; col <= gridSize; col++) {
        if (sampleCount >= sampleSize) break;

        const x = Math.floor(col * stepX);
        const y = Math.floor(row * stepY);

        // 确保坐标在有效范围内
        if (x >= 0 && x < physicalWidth && y >= 0 && y < physicalHeight) {
          const index = (y * physicalWidth + x) * 4;

          if (index >= 0 && index + 2 < data.length) {
            totalR += data[index];
            totalG += data[index + 1];
            totalB += data[index + 2];
            sampleCount++;
          }
        }
      }
    }

    // 释放 canvas 回池
    this.canvasPool.release(tempCanvas);

    // 计算平均值
    if (sampleCount === 0) {
      return defaultColor;
    }

    const avgR = Math.round(totalR / sampleCount);
    const avgG = Math.round(totalG / sampleCount);
    const avgB = Math.round(totalB / sampleCount);

    // 使用 getBrightness 方法计算亮度值
    const brightness = this.getBrightness(avgR, avgG, avgB);

    return {
      r: avgR,
      g: avgG,
      b: avgB,
      brightness
    };
  }

  /**
   * 计算颜色的亮度值
   * 使用标准公式: brightness = 0.299*R + 0.587*G + 0.114*B
   * @param r 红色分量 (0-255)
   * @param g 绿色分量 (0-255)
   * @param b 蓝色分量 (0-255)
   * @returns 亮度值 (0-255)
   */
  public getBrightness(r: number, g: number, b: number): number {
    // 确保输入值在有效范围内
    const clampedR = Math.max(0, Math.min(255, r));
    const clampedG = Math.max(0, Math.min(255, g));
    const clampedB = Math.max(0, Math.min(255, b));

    // 使用标准亮度计算公式
    // 这个公式基于人眼对不同颜色的敏感度：绿色最敏感，红色次之，蓝色最不敏感
    return Math.round(0.299 * clampedR + 0.587 * clampedG + 0.114 * clampedB);
  }

  /**
   * 根据采样颜色计算覆盖层样式
   * 深色背景（亮度 < 128）：使用深色半透明背景 + 浅色文字
   * 浅色背景（亮度 >= 128）：使用浅色半透明背景 + 深色文字
   * @param sampledColor 采样得到的背景颜色
   * @returns 覆盖层样式
   */
  public calculateOverlayStyle(sampledColor: SampledColor): OverlayStyle {
    const { brightness } = sampledColor;
    const isDarkBackground = brightness < 128;

    // 根据背景亮度计算透明度（0.85-0.95）
    // 背景越暗或越亮（极端值），透明度越高，以确保文字可读性
    const normalizedBrightness = brightness / 255;
    const distanceFromMiddle = Math.abs(normalizedBrightness - 0.5) * 2; // 0-1
    const alpha = 0.85 + distanceFromMiddle * 0.1; // 0.85-0.95

    let backgroundColor: string;
    let textColor: string;

    if (isDarkBackground) {
      // 深色背景：使用深色半透明背景（亮度 < 64）+ 浅色文字
      // 背景色基于原色调整，使其更暗
      const bgR = Math.max(0, Math.round(sampledColor.r * 0.2));
      const bgG = Math.max(0, Math.round(sampledColor.g * 0.2));
      const bgB = Math.max(0, Math.round(sampledColor.b * 0.2));
      backgroundColor = `rgba(${bgR}, ${bgG}, ${bgB}, ${alpha})`;

      // 浅色文字（白色或接近白色）
      textColor = 'rgba(255, 255, 255, 0.95)';
    } else {
      // 浅色背景：使用浅色半透明背景（亮度 >= 200）+ 深色文字
      // 背景色基于原色调整，使其更亮
      const bgR = Math.min(
        255,
        Math.round(sampledColor.r + (255 - sampledColor.r) * 0.8)
      );
      const bgG = Math.min(
        255,
        Math.round(sampledColor.g + (255 - sampledColor.g) * 0.8)
      );
      const bgB = Math.min(
        255,
        Math.round(sampledColor.b + (255 - sampledColor.b) * 0.8)
      );
      backgroundColor = `rgba(${bgR}, ${bgG}, ${bgB}, ${alpha})`;

      // 深色文字（黑色或接近黑色）
      textColor = 'rgba(0, 0, 0, 0.9)';
    }

    return {
      backgroundColor,
      textColor,
      borderRadius: 3, // 轻微圆角（2-4px范围内）
      padding: 4 // 内边距
    };
  }

  /**
   * 检测指定区域是否为纯色（颜色方差小于阈值）
   * 通过计算采样点的颜色方差来判断区域是否为纯色
   * @param rect 检测区域（相对于canvas的坐标）
   * @param threshold 方差阈值，默认100，方差小于此值认为是纯色
   * @param sampleSize 采样点数量，默认16
   * @returns 是否为纯色区域
   */
  public isUniformColor(
    rect: Rect,
    threshold: number = 100,
    sampleSize: number = 16
  ): boolean {
    if (!this.backgroundImage) {
      return false;
    }

    // 从 Canvas 池获取临时 canvas
    const dpr = window.devicePixelRatio || 1;
    const physicalWidth = Math.round(rect.width * dpr);
    const physicalHeight = Math.round(rect.height * dpr);

    const tempCanvas = this.canvasPool.acquire(physicalWidth, physicalHeight);
    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) {
      this.canvasPool.release(tempCanvas);
      return false;
    }

    // 计算背景图像中对应的区域
    const bgWidth = this.backgroundImage.width;
    const bgHeight = this.backgroundImage.height;
    const canvasWidth = this.canvas.width / dpr;
    const canvasHeight = this.canvas.height / dpr;

    // 计算缩放比例
    const scaleX = bgWidth / canvasWidth;
    const scaleY = bgHeight / canvasHeight;

    // 计算在背景图像中的源区域
    const srcX = rect.x * scaleX;
    const srcY = rect.y * scaleY;
    const srcWidth = rect.width * scaleX;
    const srcHeight = rect.height * scaleY;

    // 绘制背景图像的对应区域到临时canvas
    try {
      tempCtx.drawImage(
        this.backgroundImage,
        srcX,
        srcY,
        srcWidth,
        srcHeight,
        0,
        0,
        physicalWidth,
        physicalHeight
      );
    } catch (error) {
      logger.error('[截图] isUniformColor: 采样区域绘制失败', error);
      this.canvasPool.release(tempCanvas);
      return false;
    }

    // 获取像素数据
    let imageData: ImageData;
    try {
      imageData = tempCtx.getImageData(0, 0, physicalWidth, physicalHeight);
    } catch (error) {
      logger.error('[截图] isUniformColor: 获取像素数据失败', error);
      this.canvasPool.release(tempCanvas);
      return false;
    }

    const data = imageData.data;

    // 计算采样点的位置（均匀分布在区域内）
    const gridSize = Math.ceil(Math.sqrt(sampleSize));
    const stepX = physicalWidth / (gridSize + 1);
    const stepY = physicalHeight / (gridSize + 1);

    // 收集采样点的颜色值
    const samples: Array<{ r: number; g: number; b: number }> = [];

    for (let row = 1; row <= gridSize; row++) {
      for (let col = 1; col <= gridSize; col++) {
        if (samples.length >= sampleSize) break;

        const x = Math.floor(col * stepX);
        const y = Math.floor(row * stepY);

        // 确保坐标在有效范围内
        if (x >= 0 && x < physicalWidth && y >= 0 && y < physicalHeight) {
          const index = (y * physicalWidth + x) * 4;

          if (index >= 0 && index + 2 < data.length) {
            samples.push({
              r: data[index],
              g: data[index + 1],
              b: data[index + 2]
            });
          }
        }
      }
    }

    // 释放 canvas 回池
    this.canvasPool.release(tempCanvas);

    // 如果采样点不足，无法判断
    if (samples.length < 2) {
      return false;
    }

    // 计算每个通道的平均值
    const avgR = samples.reduce((sum, s) => sum + s.r, 0) / samples.length;
    const avgG = samples.reduce((sum, s) => sum + s.g, 0) / samples.length;
    const avgB = samples.reduce((sum, s) => sum + s.b, 0) / samples.length;

    // 计算每个通道的方差
    const varianceR =
      samples.reduce((sum, s) => sum + Math.pow(s.r - avgR, 2), 0) /
      samples.length;
    const varianceG =
      samples.reduce((sum, s) => sum + Math.pow(s.g - avgG, 2), 0) /
      samples.length;
    const varianceB =
      samples.reduce((sum, s) => sum + Math.pow(s.b - avgB, 2), 0) /
      samples.length;

    // 计算总方差（三个通道方差的平均值）
    const totalVariance = (varianceR + varianceG + varianceB) / 3;

    // 方差小于阈值则认为是纯色
    return totalVariance < threshold;
  }

  /**
   * 根据OCR块高度估算合适的字体大小
   * 基础公式: fontSize = blockHeight * 0.8
   * 边界约束: fontSize = clamp(fontSize, 12, blockHeight * 0.85)
   * @param blockHeight OCR块的高度
   * @returns 估算的字体大小
   */
  public estimateFontSize(blockHeight: number): number {
    // 处理异常输入
    if (blockHeight <= 0) {
      return 12; // 返回最小字体大小
    }

    // 基础公式：字体大小为块高度的80%
    const baseFontSize = blockHeight * 0.8;

    // 计算最大字体大小（块高度的85%）
    const maxFontSize = blockHeight * 0.85;

    // 边界约束：最小12px，最大为块高度的85%
    const minFontSize = 12;
    const clampedFontSize = Math.max(
      minFontSize,
      Math.min(baseFontSize, maxFontSize)
    );

    return Math.round(clampedFontSize);
  }

  /**
   * 根据文字内容和块宽度调整字体大小
   * 测量文字宽度，如果超出块宽度则缩小字体
   * 最小字体不低于12px
   * @param text 文字内容
   * @param blockWidth 块宽度
   * @param initialFontSize 初始字体大小
   * @param ctx Canvas上下文（用于测量文字宽度）
   * @returns 调整后的字体大小
   */
  public fitTextToWidth(
    text: string,
    blockWidth: number,
    initialFontSize: number,
    ctx: CanvasRenderingContext2D
  ): number {
    const minFontSize = 12;
    const padding = 4; // 内边距

    // 处理异常输入
    if (!text || text.length === 0) {
      return initialFontSize;
    }
    if (blockWidth <= 0) {
      return minFontSize;
    }
    if (initialFontSize <= minFontSize) {
      return minFontSize;
    }

    // 可用宽度（减去两侧内边距）
    const availableWidth = blockWidth - padding * 2;

    // 如果可用宽度太小，返回最小字体
    if (availableWidth <= 0) {
      return minFontSize;
    }

    let fontSize = initialFontSize;

    // 保存当前字体设置
    const originalFont = ctx.font;

    // 逐步缩小字体直到文字适合宽度或达到最小字体
    while (fontSize > minFontSize) {
      ctx.font = `${fontSize}px sans-serif`;
      const textWidth = ctx.measureText(text).width;

      if (textWidth <= availableWidth) {
        break;
      }

      // 缩小字体（每次减少1px）
      fontSize -= 1;
    }

    // 恢复原始字体设置
    ctx.font = originalFont;

    // 确保不低于最小字体
    return Math.max(fontSize, minFontSize);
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
  async processScreenshot(
    action: 'copy' | 'save',
    includeTranslation = false
  ): Promise<void> {
    const canvas = this.composeSelection(
      includeTranslation ? 'translation' : 'image'
    );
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
    const overlay = this.translationOverlay;
    if (
      output === 'translation' &&
      (!overlay.isVisible ||
        overlay.isLoading ||
        !overlay.blocks.length ||
        overlay.errorMessage)
    ) {
      throw new Error(i18n.global.t('screenshotTool.ocrTranslationFailed'));
    }
    return composeScreenshot(
      this.backgroundImage,
      this.selectionRect,
      window.devicePixelRatio || 1,
      this.annotations,
      this.selectionCornerRadius,
      output,
      (ctx) => this.drawTranslationOverlay(ctx)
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

      // 获取窗口信息进行坐标转换
      const windowInfo = (await invoke('get_window_info')) as {
        x: number;
        y: number;
        scale: number;
      };
      const scale = windowInfo?.scale || 1;

      // 计算实际屏幕坐标（用于贴图窗口定位）
      const screenX = Math.round(windowInfo.x + x * scale);
      const screenY = Math.round(windowInfo.y + y * scale);
      const screenWidth = Math.round(width * scale);
      const screenHeight = Math.round(height * scale);
      const screenRight = Math.round(windowInfo.x + window.innerWidth * scale);
      const screenBottom = Math.round(
        windowInfo.y + window.innerHeight * scale
      );
      const screen = {
        x: windowInfo.x,
        y: windowInfo.y,
        width: screenRight - windowInfo.x,
        height: screenBottom - windowInfo.y
      };
      let windowBounds: Rect;
      if (mode === 'pin') {
        windowBounds = getPinWindowBounds(
          { x: screenX, y: screenY, width: screenWidth, height: screenHeight },
          screen,
          scale
        );
      } else {
        const width = Math.min(
          Math.max(screenWidth, Math.round(760 * scale)),
          screen.width
        );
        const height = Math.min(
          Math.max(screenHeight, Math.round(520 * scale)),
          screen.height
        );
        const expandedX = Math.round(
          screenX - Math.max(0, width - screenWidth) / 2
        );
        windowBounds = {
          x: Math.max(screen.x, Math.min(expandedX, screenRight - width)),
          y: Math.max(screen.y, Math.min(screenY, screenBottom - height)),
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
    try {
      // Freeze pixels before any asynchronous model or capability lookup.
      const canvas = this.composeSelection('recognition');
      const dpr = window.devicePixelRatio || 1;
      const local = overlay.engine === 'local-ai';
      await requireScreenshotPlugin(local ? 'local-ai' : 'translation');
      signal.throwIfAborted();

      let result: Pick<OcrResult, 'blocks' | 'full_text'>;
      try {
        const { recognizeFromCanvas } = await LazyLoader.loadOCR();
        signal.throwIfAborted();
        result = await recognizeFromCanvas(canvas, signal);
      } catch (error) {
        signal.throwIfAborted();
        if (!local) throw error;
        result = { blocks: [], full_text: '' };
      }
      if (local && !result.full_text.trim() && !result.blocks.length) {
        overlay.loadingStage = 'starting-service';
        this.notifyTranslationChange();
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
      overlay.sourceBlocks = sortOcrTextBlocksByReadingOrder(positioned).map(
        (block) => this.toDisplayBlock(block, dpr)
      );
      // Preserve the full transcript if only some of its lines have reliable boxes.
      const paragraphs = reflowOcrBlocks(
        positioned.length === result.blocks.length ? positioned : []
      ).map((paragraph) => this.toDisplayParagraph(paragraph, dpr));
      if (paragraphs.length) {
        overlay.paragraphBlocks = paragraphs;
      } else if (result.full_text.trim()) {
        overlay.unpositionedParagraphs = transcriptSections(
          result.full_text
        ).map(({ type, text }) => ({
          text,
          blocks: [],
          isCodeBlock: type === 'code'
        }));
      } else {
        throw new Error(i18n.global.t('pin.noTextRecognized'));
      }
      const source = detectTranslationLanguage(result.full_text);
      overlay.sourceLanguage = source;
      overlay.targetLanguage = resolveScreenshotTarget(
        source,
        this.targetPreference
      );
      const entries = overlay.unpositionedParagraphs || paragraphs;
      overlay.total = entries.length;
      for (const paragraph of entries) paragraph.translationStatus = 'pending';
      if (local) overlay.loadingStage = 'translating';
      this.notifyTranslationChange();
      await this.runTranslationQueue(overlay, signal);
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      overlay.errorMessage = this.getOcrTranslationErrorMessage(message);
    } finally {
      if (!signal.aborted) {
        overlay.isLoading = false;
        overlay.loadingStage = undefined;
        this.notifyTranslationChange();
      }
    }
  }

  private async runTranslationQueue(
    overlay: TranslationOverlay,
    signal: AbortSignal
  ): Promise<void> {
    const paragraphs =
      overlay.unpositionedParagraphs || overlay.paragraphBlocks;
    if (!paragraphs) return;
    const publish = () => {
      if (signal.aborted) return;
      overlay.completed = paragraphs.filter(
        (p) => p.translationStatus !== 'pending'
      ).length;
      overlay.partialFailureCount = paragraphs.filter(
        (p) => p.translationStatus === 'failed'
      ).length;
      if (overlay.paragraphBlocks) {
        overlay.blocks = overlay.paragraphBlocks
          .filter((p) => p.translationStatus !== 'pending')
          .map((p) => this.toLegacyOverlayBlock(p));
      }
      overlay.readingText = paragraphs
        .filter((p) => p.translationStatus !== 'pending')
        .map((p) => p.translatedText ?? p.text)
        .join('\n\n');
      if (overlay.partialFailureCount === paragraphs.length)
        overlay.errorMessage = paragraphs[0].translationError;
      this.notifyTranslationChange();
    };
    await translateParagraphs(
      paragraphs,
      overlay.engine,
      this.targetPreference,
      this.offlineModelActivated,
      signal,
      publish
    );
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
    for (const paragraph of overlay.unpositionedParagraphs ||
      overlay.paragraphBlocks ||
      []) {
      if (paragraph.translationStatus !== 'failed') continue;
      paragraph.translationStatus = 'pending';
      paragraph.translationError = undefined;
    }
    overlay.errorMessage = undefined;
    overlay.completed = (overlay.total || 0) - overlay.partialFailureCount;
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

  private toDisplayParagraph(
    paragraph: ParagraphBlock,
    dpr: number
  ): ParagraphBlock {
    return {
      ...paragraph,
      blocks: paragraph.blocks.map((block) => this.toDisplayBlock(block, dpr)),
      bbox: {
        x: paragraph.bbox.x / dpr,
        y: paragraph.bbox.y / dpr,
        width: paragraph.bbox.width / dpr,
        height: paragraph.bbox.height / dpr
      },
      fontSize: paragraph.fontSize ? paragraph.fontSize / dpr : undefined,
      lineHeight: paragraph.lineHeight ? paragraph.lineHeight / dpr : undefined
    };
  }

  private toLegacyOverlayBlock(paragraph: ParagraphBlock): OcrTextBlock {
    return {
      text: paragraph.text,
      x: paragraph.bbox.x,
      y: paragraph.bbox.y,
      width: paragraph.bbox.width,
      height: paragraph.bbox.height,
      fontSize: paragraph.fontSize || 16,
      lineHeight: paragraph.lineHeight || (paragraph.fontSize || 16) * 1.4,
      angle: paragraph.angle || 0,
      translatedText: paragraph.translatedText || paragraph.text,
      isCodeBlock: paragraph.isCodeBlock
    };
  }

  clearTranslationOverlay(): void {
    this.translationController?.abort();
    this.translationController = undefined;
    this.translationBounds = undefined;
    this.translationOverlay = {
      blocks: [],
      isVisible: false,
      isLoading: false,
      sourceLanguage: 'auto',
      targetLanguage: this.targetPreference,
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

    // 清理 Canvas 池
    this.canvasPool.clear();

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
    this.translationOverlay.blocks = [];
    this.translationOverlay.sourceBlocks = undefined;
    this.translationOverlay.paragraphBlocks = [];
    this.translationOverlay.unpositionedParagraphs = undefined;
    this.translationOverlay.readingText = undefined;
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
