// Unit-check WAV encoder/downmix/resample: node scripts/test-wav.mjs
import assert from "node:assert";
import { downmixToMono, resampleMono, encodeWavPcm16, TARGET_SAMPLE_RATE } from "../lib/wav.mjs";

// 1s stereo sine at 48kHz -> mono -> 16kHz -> WAV
const n = 48000, L = new Float32Array(n), R = new Float32Array(n);
for (let i = 0; i < n; i++) { L[i] = Math.sin(2*Math.PI*440*i/n) * 0.5; R[i] = L[i]; }
const mono = downmixToMono([L, R]);
assert.equal(mono.length, n);
assert.ok(Math.abs(mono[100] - L[100]) < 1e-6, "downmix identical channels");
const rs = resampleMono(mono, 48000);
assert.equal(rs.length, 16000, "resampled length");
const wav = encodeWavPcm16(rs);
assert.equal(wav.length, 44 + 16000*2, "wav byte length");
const s = (a,b) => String.fromCharCode(...wav.slice(a,b));
assert.equal(s(0,4), "RIFF"); assert.equal(s(8,12), "WAVE");
assert.equal(s(12,16), "fmt "); assert.equal(s(36,40), "data");
const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
assert.equal(v.getUint32(4, true), 36 + 32000, "RIFF size");
assert.equal(v.getUint16(20, true), 1, "PCM");
assert.equal(v.getUint16(22, true), 1, "mono");
assert.equal(v.getUint32(24, true), TARGET_SAMPLE_RATE, "16kHz");
assert.equal(v.getUint32(28, true), 32000, "byte rate");
assert.equal(v.getUint16(34, true), 16, "16-bit");
assert.equal(v.getUint32(40, true), 32000, "data size");
// clipping
const clip = encodeWavPcm16(new Float32Array([2, -2, 0]));
const cv = new DataView(clip.buffer, clip.byteOffset, clip.byteLength);
assert.equal(cv.getInt16(44, true), 0x7fff); assert.equal(cv.getInt16(46, true), -0x8000);
console.log("PASS wav encoder/downmix/resample (44-byte header, 16kHz mono 16-bit PCM)");
