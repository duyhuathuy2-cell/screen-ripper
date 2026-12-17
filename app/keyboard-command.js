// Match only an explicit prefix. Never run a command contained in dictated text.
const polite =
  /^(?:请你?|請你?|麻烦你?|麻煩你?)?(?:你?帮我|你?幫我|给我|給我)?[，, \t]*/u;
const typePrefix =
  /^(?:(?:在|往)(?:这里|這裡|此处|当前光标处|当前输入框|输入框)(?:里|中)?\s*)?(?:输\s*入(?!框|法|设备|模式)|輸\s*入(?!框|法)|键入|鍵入|打字|打出|写上|填入)(?:一下)?[ \t]*(?:[：:，,][ \t]*)?/u;
const names = new Map(
  Object.entries({
    回车: "enter",
    回車: "enter",
    换行: "enter",
    空格: "space",
    退格: "backspace",
    删除: "delete",
    刪除: "delete",
    制表: "tab",
    退出键: "escape",
    向上: "up",
    向下: "down",
    向左: "left",
    向右: "right",
    上箭头: "up",
    下箭头: "down",
    左箭头: "left",
    右箭头: "right",
    上一页: "pageup",
    下一页: "pagedown",
    行首: "home",
    行尾: "end",
    控制: "ctrl",
    换挡: "shift",
    视窗: "meta",
  }),
);
const edits = new Map(
  Object.entries({
    全选: "primary+a",
    全選: "primary+a",
    全选文字: "primary+a",
    复制: "primary+c",
    复制选中内容: "primary+c",
    粘贴: "primary+v",
    粘貼: "primary+v",
    剪切: "primary+x",
    撤销: "primary+z",
    撤銷: "primary+z",
    重做: "primary+y",
  }),
);
function dictation(input) {
  const text = input.trimStart().replace(polite, "");
  const prefix = typePrefix.exec(text);
  if (!prefix) return;
  const payload = text.slice(prefix[0].length);
  if (!payload.trim()) return "";
  const quoted = /^(?:“([\s\S]*)”|「([\s\S]*)」|"([\s\S]*)")[。！!]?$/u.exec(
    payload,
  );
  return quoted ? (quoted[1] ?? quoted[2] ?? quoted[3]) : payload;
}
function keyCommand(input) {
  const command = input
    .trim()
    .replace(polite, "")
    .replace(/[。！!]$/u, "")
    .replace(/\s+/gu, "");
  if (edits.has(command)) return edits.get(command);
  const match = /^(?:按一下|按下|按|敲一下|敲|快捷键)(.+)$/u.exec(command);
  if (!match && !/^(?:回车|回車|空格|退格|制表)(?:键|鍵)?$/u.test(command))
    return;
  const parts = (match?.[1] ?? command)
    .replace(/^键盘(?:上的?)?/u, "")
    .split(/[+＋加]/u);
  if (parts.length > 5) return;
  return parts
    .map((part) => {
      const key = part.replace(/[键鍵]$/u, "");
      return names.get(part) ?? names.get(key) ?? key;
    })
    .join("+");
}
module.exports = { dictation, keyCommand };
