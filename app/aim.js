const { hit } = require("./controls/map");

// Look for the same high-contrast left and right boundaries on several
// scanlines above and below the label. Never infer a shift from text alone.
function paintedCenter(bitmap, width, height, step, bounds) {
  if (!width || !height || bitmap.length !== width * height * 4) return;
  const scale = width / bounds.width;
  const x = Math.round((step.x * width) / 1000),
    y = Math.round((step.y * height) / 1000);
  const limit = Math.round(176 * scale),
    margin = Math.max(2, Math.round(5 * scale));
  const candidates = [];
  for (const d of [5, 8, 11, 14, 17, 20])
    for (const sign of [-1, 1]) {
      const row = y + sign * Math.round(d * scale);
      if (row < 1 || row >= height - 1) continue;
      const seed = x - margin;
      if (seed < 2 || seed >= width - 2) continue;
      const offset = row * width * 4;
      const delta = (i, j) =>
        Math.max(
          ...[0, 1, 2].map((c) =>
            Math.abs(bitmap[offset + 4 * i + c] - bitmap[offset + 4 * j + c]),
          ),
        );
      let l = seed,
        r = seed;
      while (l > 0 && seed - l <= limit && delta(seed, l - 1) < 32) l--;
      while (r < width - 1 && r - seed <= limit && delta(seed, r + 1) < 32) r++;
      const w = r + 1 - l;
      if (
        w < 22 * scale ||
        w > limit ||
        l < 2 ||
        r >= width - 2 ||
        x > r + margin ||
        x < l + w * 0.75
      )
        continue;
      if (
        delta(seed, l - 2) < 44 ||
        delta(seed, r + 2) < 44 ||
        delta(l - 2, r + 2) > 36
      )
        continue;
      candidates.push({ l, r, sign });
    }
  const stable = candidates.filter((a) =>
    [-1, 1].every(
      (s) =>
        candidates.filter(
          (b) =>
            b.sign === s &&
            Math.abs(a.l - b.l) <= 2 &&
            Math.abs(a.r - b.r) <= 2,
        ).length >= 2,
    ),
  );
  if (!stable.length) return;
  const centers = stable.map(({ l, r }) => (l + r + 1) / 2);
  if (Math.max(...centers) - Math.min(...centers) > 3) return;
  return (
    (Math.round(centers.reduce((a, b) => a + b, 0) / centers.length / scale) *
      1000) /
    bounds.width
  );
}

function aim(step, text, controls, bounds, readBitmap, offset = 0) {
  if (!step.action.includes("click") || step.x == null || step.y == null)
    return step;
  const near = controls.filter(
    (c) =>
      Math.abs(c.y - step.y) <= c.h * 0.55 &&
      Math.abs(c.x - step.x) <= c.w * 0.62,
  );
  const normalize = (s) =>
    s.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
  const command = normalize(text || "");
  const named = near.filter(
    (c) => normalize(c.name).length >= 2 && command.includes(normalize(c.name)),
  );
  const current = hit(controls, step.x, step.y);
  const candidate = named.length === 1 ? named[0] : current;
  if (candidate && hit(controls, candidate.x, candidate.y) === candidate) {
    if (candidate !== current && current)
      throw Error("坐标和按钮名称不一致，已取消点击。");
    if (
      candidate === named[0] ||
      ((candidate.w * bounds.width) / 1000 <= 180 &&
        (candidate.h * bounds.height) / 1000 <= 72 &&
        step.x > candidate.x + candidate.w * 0.24)
    )
      return { ...step, x: candidate.x, y: candidate.y };
    return step;
  }
  if (controls.some((c) => hit([c], step.x, step.y))) return step;
  const image = readBitmap?.();
  const corrected =
    image && paintedCenter(image.data, image.width, image.height, step, bounds);
  const x = corrected ?? step.x + (offset * 1000) / bounds.width;
  if (x < 0 || x >= 1000 || controls.some((c) => hit([c], x, step.y)))
    return step;
  return x === step.x ? step : { ...step, x };
}
module.exports = { aim, paintedCenter };
