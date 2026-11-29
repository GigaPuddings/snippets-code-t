import SnapWorker from './visualSnap.worker?worker&inline';
import type { Point, Rect } from './types';

interface Query {
  point: Point;
  bounds: Rect;
  receive: (rect: Rect | null) => void;
}

/** Keep only the newest hover point while the worker samples the frozen frame. */
export class VisualSnapClient {
  private worker?: Worker;
  private busy = true;
  private active?: Query;
  private next?: Query;

  constructor(image: CanvasImageSource, width: number, height: number) {
    try {
      const worker = new SnapWorker();
      this.worker = worker;
      worker.onerror = () => this.close();
      worker.onmessage = ({ data }: MessageEvent<Rect | null>) => {
        this.active?.receive(data);
        this.active = undefined;
        this.busy = false;
        this.sendNext();
      };
      void createImageBitmap(image)
        .then((bitmap) => {
          if (this.worker !== worker) bitmap.close();
          else worker.postMessage({ image: bitmap, width, height }, [bitmap]);
        })
        .catch(() => this.close());
    } catch {
      // Window and accessibility snapping still work when workers are unavailable.
      this.close();
    }
  }

  detect(query: Query): void {
    if (!this.worker) return;
    this.next = query;
    this.sendNext();
  }

  private sendNext(): void {
    if (this.busy || !this.next || !this.worker) return;
    this.active = this.next;
    this.next = undefined;
    this.busy = true;
    this.worker.postMessage({
      point: this.active.point,
      bounds: this.active.bounds
    });
  }

  close(): void {
    this.worker?.terminate();
    this.worker = this.next = this.active = undefined;
  }
}
