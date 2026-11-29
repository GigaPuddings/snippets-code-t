import { VisualElementDetector } from './VisualElementDetector';
import type { Point, Rect } from './types';

type Query =
  | { image: ImageBitmap; width: number; height: number }
  | { point: Point; bounds: Rect };

let detector: VisualElementDetector | null = null;
self.onmessage = ({ data }: MessageEvent<Query>) => {
  if ('image' in data) {
    try {
      detector = VisualElementDetector.fromImage(
        data.image,
        data.width,
        data.height
      );
    } finally {
      data.image.close();
    }
    self.postMessage(null);
  } else {
    self.postMessage(detector?.detect(data.point, data.bounds) ?? null);
  }
};
