export const TARGET_SAMPLE_RATE: number;
export function downmixToMono(channels: Float32Array[]): Float32Array;
export function resampleMono(samples: Float32Array, fromRate: number, toRate?: number): Float32Array;
export function encodeWavPcm16(samples: Float32Array, sampleRate?: number): Uint8Array;
