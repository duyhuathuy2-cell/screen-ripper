function micCheck(text) {
  return /^(?:你|您)?(?:能|可以)?听(?:得|的)?(?:到|见|清|清楚)我(?:的声音|说话|讲话)?(?:吗|嘛|么|不)$/u.test(
    text.replace(/[，,。！？!?\s]/gu, ""),
  )
    ? "能听到。刚才识别到「" + text + "」"
    : null;
}
module.exports = { micCheck };
