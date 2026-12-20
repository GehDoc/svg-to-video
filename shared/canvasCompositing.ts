/**
 * Composites an image onto a 2D canvas context, handling background colors and color keying.
 *
 * When `needsColorKeying` is true (e.g. for transparent GIF exports):
 * - The canvas background remains transparent.
 * - Semi-transparent anti-aliased edge pixels are keyed against `backgroundColor`
 *   using 'source-in' + 'source-over' compositing to prevent halos.
 *
 * When `needsColorKeying` is false:
 * - If `backgroundColor` is provided, fills the canvas with that solid background.
 * - Draws the image source on top.
 */
export function compositeFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  backgroundColor?: string,
  needsColorKeying?: boolean
): void {
  ctx.clearRect(0, 0, width, height);
  if (backgroundColor) {
    if (needsColorKeying) {
      ctx.drawImage(source, 0, 0, width, height);
      ctx.globalCompositeOperation = 'source-in';
    }
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.drawImage(source, 0, 0, width, height);
}

export interface PixelBufferScratchSurface {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
}

/**
 * Validates raw RGBA pixel-buffer frame metadata and byte length against
 * the active encoder canvas dimensions.
 */
export function assertValidPixelBufferFrame(
  width: number,
  height: number,
  buffer: ArrayBuffer,
  expectedWidth: number,
  expectedHeight: number
): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width !== expectedWidth ||
    height !== expectedHeight
  ) {
    throw new Error(
      `Pixel buffer dimensions ${width}x${height} do not match encoder canvas ${expectedWidth}x${expectedHeight}.`
    );
  }
  const expectedBytes = width * height * 4;
  if (!Number.isSafeInteger(expectedBytes)) {
    throw new Error('Pixel buffer dimensions exceed safe byte bounds.');
  }
  const byteLengthGetter = Object.getOwnPropertyDescriptor(
    ArrayBuffer.prototype,
    'byteLength'
  )?.get;
  let actualByteLength: number;
  try {
    actualByteLength =
      typeof byteLengthGetter === 'function'
        ? Number(byteLengthGetter.call(buffer))
        : buffer.byteLength;
  } catch {
    throw new Error('Pixel buffer payload must be an ArrayBuffer.');
  }
  if (actualByteLength !== expectedBytes) {
    throw new Error(
      `Pixel buffer byteLength ${actualByteLength} does not match expected ${expectedBytes}.`
    );
  }
}

/**
 * Composites an RGBA ArrayBuffer frame directly onto a 2D canvas context
 * without round-tripping through `createImageBitmap(imageData)`.
 */
export function compositePixelBuffer(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  buffer: ArrayBuffer,
  expectedWidth: number,
  expectedHeight: number,
  ensureScratchSurface: () => PixelBufferScratchSurface,
  backgroundColor?: string,
  needsColorKeying?: boolean
): void {
  assertValidPixelBufferFrame(
    width,
    height,
    buffer,
    expectedWidth,
    expectedHeight
  );

  const imageData = new ImageData(new Uint8ClampedArray(buffer), width, height);

  if (!backgroundColor) {
    ctx.clearRect(0, 0, width, height);
    ctx.putImageData(imageData, 0, 0);
    return;
  }

  const scratch = ensureScratchSurface();
  if (scratch.canvas.width !== width || scratch.canvas.height !== height) {
    scratch.canvas.width = width;
    scratch.canvas.height = height;
  }
  scratch.ctx.clearRect(0, 0, width, height);
  scratch.ctx.putImageData(imageData, 0, 0);

  compositeFrame(
    ctx,
    scratch.canvas,
    width,
    height,
    backgroundColor,
    needsColorKeying
  );
}
