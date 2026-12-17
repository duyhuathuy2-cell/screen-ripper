const { setTimeout: delay } = require("node:timers/promises");
// DeepSeek needs a still image only when a request cannot be resolved locally.
async function primarySnapshot(capturer, primary) {
  const target = primary();
  const { width, height } = target.size;
  const thumbnailSize = {
    width: Math.round(width * target.scaleFactor),
    height: Math.round(height * target.scaleFactor),
  };
  for (let i = 0; i < 2; i++) {
    const sources = await capturer.getSources({
      types: ["screen"],
      thumbnailSize,
    });
    const current = primary();
    if (
      current.id !== target.id ||
      current.size.width !== width ||
      current.size.height !== height ||
      current.scaleFactor !== target.scaleFactor
    )
      throw Error("Display changed. Ask again.");
    const source =
      sources.find((s) => s.display_id === String(target.id)) ||
      (sources.length === 1 && !sources[0].display_id ? sources[0] : null);
    if (source?.thumbnail && !source.thumbnail.isEmpty())
      return source.thumbnail;
    if (!i) await delay(100);
  }
  throw Error("No screen image from the desktop.");
}
module.exports = { primarySnapshot };
