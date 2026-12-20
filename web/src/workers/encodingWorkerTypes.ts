import type { EncoderOptions } from '../utils/encoders/types';

export type EncodingWorkerRequest =
  | {
      id: number;
      type: 'INIT';
      options: EncoderOptions;
    }
  | {
      id: number;
      type: 'ADD_FRAME';
      bitmap: ImageBitmap;
      timeMs: number;
      durationMs: number;
    }
  | {
      id: number;
      type: 'ADD_FRAME_PIXELS';
      width: number;
      height: number;
      buffer: ArrayBuffer;
      timeMs: number;
      durationMs: number;
    }
  | {
      id: number;
      type: 'PREPARE_HOLD';
      bitmap: ImageBitmap;
    }
  | {
      id: number;
      type: 'PREPARE_HOLD_PIXELS';
      width: number;
      height: number;
      buffer: ArrayBuffer;
    }
  | {
      id: number;
      type: 'ADD_HOLD_FRAME';
      timeMs: number;
      durationMs: number;
    }
  | {
      id: number;
      type: 'FINALIZE';
    }
  | {
      id: number;
      type: 'CANCEL';
    };

export type EncodingWorkerResponse =
  | {
      type: 'READY';
    }
  | {
      id: number;
      type: 'INIT_OK';
      needsColorKeying: boolean;
    }
  | {
      id: number;
      type: 'HOLD_READY';
    }
  | {
      id: number;
      type: 'FRAME_OK';
    }
  | {
      id: number;
      type: 'FINALIZE_OK';
      buffer: ArrayBuffer;
      mimeType: string;
    }
  | {
      id: number;
      type: 'CANCEL_OK';
    }
  | {
      id: number;
      type: 'ERROR';
      message: string;
    };
