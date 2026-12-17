// One 20 ms mono PCM16 frame. Keep the gate ahead of any gain or denoising.
const silence = Buffer.alloc(640);
function gate(mode = "near", denoise = () => {}) {
  const threshold = mode === "normal" ? 0 : mode === "strict" ? 1250 : 540;
  let tail = 0,
    recent = 0;
  const prefix = [];
  return (bytes) => {
    if (bytes?.byteLength !== 640) return [];
    const data = Buffer.from(bytes);
    if (data.length !== 640) return [];
    let power = 0;
    for (let i = 0; i < 640; i += 2) power += data.readInt16LE(i) ** 2;
    denoise(data);
    if (!threshold) return [data];
    const strong = power >= 320 * threshold ** 2;
    // Two loud frames in 80 ms reject isolated knocks. A short pre-roll
    // preserves initial consonants. Keep silence flowing to the ASR endpoint.
    const open = strong && recent > 0;
    recent = strong ? 3 : Math.max(0, recent - 1);
    if (open) tail = 18;
    if (tail > 0) {
      tail--;
      return prefix.length ? [...prefix.splice(0), data] : [data];
    }
    prefix.push(data);
    if (prefix.length > 7) prefix.shift();
    return [silence];
  };
}
function createFilter(mode) {
  const lib = require("koffi").load(
    require("./windows-runtime").helper("dsp/speexdsp.dll"),
  );
  const init = lib.func("void *speex_preprocess_state_init(int, int)");
  const ctl = lib.func("int speex_preprocess_ctl(void *, int, void *)");
  const run = lib.func("int speex_preprocess_run(void *, void *)");
  const destroy = lib.func("void speex_preprocess_state_destroy(void *)");
  let ptr = init(320, 16000);
  if (!ptr) throw Error("SpeexDSP initialization failed");
  for (const [key, value] of [
    [0, 1],
    [2, 0],
    [18, -14],
  ]) {
    if (ctl(ptr, key, new Int32Array([value])) !== 0) {
      destroy(ptr);
      throw Error("SpeexDSP configuration failed");
    }
  }
  const process = gate(mode, (data) => run(ptr, data));
  return {
    process(bytes) {
      return ptr ? process(bytes) : [];
    },
    close() {
      if (ptr) destroy(ptr);
      ptr = null;
    },
  };
}
module.exports = { gate, createFilter };
