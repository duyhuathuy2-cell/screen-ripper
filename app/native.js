// Bind once. No shell or helper process on the input path.
const ffi = require("koffi");
const {
  windowsTyping,
  waitForApprovalRelease,
  waitForEnterRelease,
} = require("./input-guard");
const { normalizeShortcut } = require("./commands");
const mac = process.platform === "darwin";
const keys = {
  enter: [36, 13],
  tab: [48, 9],
  space: [49, 32],
  escape: [53, 27],
  backspace: [51, 8],
  delete: [117, 46],
  left: [123, 37],
  right: [124, 39],
  down: [125, 40],
  up: [126, 38],
  home: [115, 36],
  end: [119, 35],
  pageup: [116, 33],
  pagedown: [121, 34],
  primary: [55, 17],
  ctrl: [59, 17],
  shift: [56, 16],
  alt: [58, 18],
  meta: [55, 91],
  "-": [27, 189],
  "=": [24, 187],
  ",": [43, 188],
  ".": [47, 190],
  "/": [44, 191],
  "[": [33, 219],
  "]": [30, 221],
};
[
  0, 11, 8, 2, 14, 3, 5, 4, 34, 38, 40, 37, 46, 45, 31, 35, 12, 15, 1, 17, 32,
  9, 13, 7, 16, 6,
].forEach((code, i) => (keys[String.fromCharCode(97 + i)] = [code, 65 + i]));
[29, 18, 19, 20, 21, 23, 22, 26, 28, 25].forEach(
  (code, i) => (keys[i] = [code, 48 + i]),
);

function quartz() {
  const lib = ffi.load(
    "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
  );
  const point = ffi.struct("SkyPoint", { x: "double", y: "double" });
  const mouse = lib.func("CGEventCreateMouseEvent", "void *", [
    "void *",
    "int",
    point,
    "int",
  ]);
  const wheel = lib.func(
    "void *CGEventCreateScrollWheelEvent(void *, int, uint32_t, ...)",
  );
  const keyboard = lib.func(
    "void *CGEventCreateKeyboardEvent(void *, uint16_t, bool)",
  );
  const unicode = lib.func(
    "void CGEventKeyboardSetUnicodeString(void *, unsigned long, const void *)",
  );
  const flags = lib.func("void CGEventSetFlags(void *, uint64_t)");
  const field = lib.func(
    "void CGEventSetIntegerValueField(void *, int, int64_t)",
  );
  const post = lib.func("void CGEventPost(int, void *)");
  const release = lib.func("void CFRelease(void *)");
  const idle = lib.func(
    "double CGEventSourceSecondsSinceLastEventType(int, uint32_t)",
  );
  const emit = (e) => {
    post(0, e);
    release(e);
  };
  return {
    typing: () => idle(1, 10) < 0.032,
    move: (p) => emit(mouse(null, 5, p, 0)),
    click(p, button, count) {
      const right = button === "right";
      for (let i = 1; i <= count; i++)
        for (const type of right ? [3, 4] : [1, 2]) {
          const e = mouse(null, type, p, +right);
          field(e, 1, i);
          emit(e);
        }
    },
    scroll: (dy) => emit(wheel(null, 0, 1, "int", -dy)),
    key(code, down, mask) {
      const e = keyboard(null, code, down);
      flags(e, mask);
      emit(e);
    },
    type(value) {
      for (const chunk of value.match(/.{1,12}/gsu) || []) {
        for (const down of [true, false]) {
          const e = keyboard(null, 0, down);
          flags(e, 0);
          unicode(e, chunk.length, Buffer.from(chunk, "utf16le"));
          emit(e);
        }
      }
    },
  };
}
function windows() {
  const lib = ffi.load("user32.dll");
  const move = lib.func("int SetCursorPos(int, int)");
  const mouse = lib.func(
    "void mouse_event(uint32_t, uint32_t, uint32_t, uint32_t, uintptr_t)",
  );
  const send = lib.func("uint32_t SendInput(uint32_t, const void *, int)");
  const active = lib.func("void *GetForegroundWindow()");
  const owner = lib.func(
    "uint32_t GetWindowThreadProcessId(void *, _Out_ uint32_t *)",
  );
  const visible = lib.func("int IsWindowVisible(void *)");
  const fromPoint = lib.func("void *WindowFromPoint(int64_t)");
  const ancestor = lib.func("void *GetAncestor(void *, uint32_t)");
  function windowAt({ x, y }) {
    const point = Buffer.alloc(8);
    point.writeInt32LE(x, 0);
    point.writeInt32LE(y, 4);
    const child = fromPoint(point.readBigInt64LE());
    return child && ancestor(child, 2);
  }
  const windowClass = lib.func("int GetClassNameW(void *, void *, int)");
  const windowTitle = lib.func("int GetWindowTextW(void *, void *, int)");
  const post = lib.func(
    "int PostMessageW(void *, uint32_t, uintptr_t, intptr_t)",
  );
  function identify(hwnd) {
    if (!hwnd) return;
    const pid = [0];
    const thread = owner(hwnd, pid);
    if (!thread || !pid[0] || pid[0] === process.pid) return;
    const buffer = Buffer.alloc(512);
    const name = buffer.toString(
      "utf16le",
      0,
      2 * windowClass(hwnd, buffer, 256),
    );
    if (
      !name ||
      /^(?:Progman|WorkerW|Shell_(?:Secondary)?TrayWnd|#32768|#32770|.*CursorOverlay)$/i.test(
        name,
      )
    )
      return;
    return { hwnd, pid: pid[0], thread, name };
  }
  function windowState(target) {
    const current = identify(target.hwnd);
    if (
      !current ||
      current.pid !== target.pid ||
      current.thread !== target.thread ||
      current.name !== target.name
    )
      return "closed";
    if (!visible(target.hwnd)) return "hidden";
    return active() === target.hwnd ? "active" : "background";
  }
  const focus = lib.func("int SetForegroundWindow(void *)");
  const held = lib.func("int16_t GetAsyncKeyState(int)");
  // Page Up through the arrows and Delete share scan codes with the keypad.
  // Without the extended flag, Num Lock makes Windows release Shift around them.
  const extended = new Set([33, 34, 35, 36, 37, 38, 39, 40, 46]);
  function key(code, down, unicode = false) {
    const b = Buffer.alloc(40);
    b.writeUInt32LE(1);
    b.writeUInt16LE(code, unicode ? 10 : 8);
    b.writeUInt32LE(
      (unicode ? 4 : extended.has(code) ? 1 : 0) | (down ? 0 : 2),
      12,
    );
    if (!send(1, b, 40)) throw Error("Windows blocked input to this window.");
  }
  return {
    active,
    focus,
    closeTarget(hwnd = active()) {
      const target = identify(hwnd);
      if (!target || !visible(hwnd)) return;
      const buffer = Buffer.alloc(256);
      target.title = buffer.toString(
        "utf16le",
        0,
        2 * windowTitle(hwnd, buffer, 128),
      );
      return target;
    },
    windowState,
    windowAt,
    ownPoint(point) {
      const pid = [0],
        hwnd = windowAt(point);
      return !!hwnd && !!owner(hwnd, pid) && pid[0] === process.pid;
    },
    requestClose(target) {
      // WM_SYSCOMMAND / SC_CLOSE follows the title bar close path, including
      // any app save prompt or minimize-to-tray handler. Target this HWND only.
      return (
        windowState(target) === "active" &&
        !!post(target.hwnd, 0x0112, 0xf060, 0)
      );
    },
    typing: () => windowsTyping(held),
    mouseHeld: () => [1, 2, 4, 5, 6].some((button) => held(button) < 0),
    enterHeld: () => held(13) < 0,
    waitForApprovalRelease: (options) => waitForApprovalRelease(held, options),
    waitForEnterRelease: (options) => waitForEnterRelease(held, options),
    move: (p) => {
      if (!move(p.x, p.y)) throw Error("Windows could not move the pointer.");
    },
    click(p, button, count) {
      const flag = button === "right" ? 8 : 2;
      // On Win64 INPUT is 40 bytes. MOUSEINPUT.dwFlags is at offset 20.
      const events = Buffer.alloc(80 * count);
      for (let i = 0; i < count; i++) {
        events.writeUInt32LE(flag, i * 80 + 20);
        events.writeUInt32LE(flag * 2, i * 80 + 60);
      }
      const sent = send(count * 2, events, 40);
      if (sent % 2) mouse(flag * 2, 0, 0, 0, 0);
      if (sent !== count * 2)
        throw Error("Windows 未完整接收鼠标操作，请检查目标窗口权限。");
    },
    scroll: (dy) => mouse(2048, 0, 0, -dy >>> 0, 0),
    key: (code, down) => key(code, down),
    type(value) {
      for (let i = 0; i < value.length; i++)
        for (const down of [true, false]) key(value.charCodeAt(i), down, true);
    },
  };
}
const driver = mac ? quartz() : windows();
driver.press = (value) => {
  const chord = normalizeShortcut(value).split("+");
  const modifiers = {
    primary: 1 << 20,
    meta: 1 << 20,
    shift: 1 << 17,
    ctrl: 1 << 18,
    alt: 1 << 19,
  };
  if (
    chord.length > 5 ||
    chord.some(
      (k, i) =>
        !Object.hasOwn(keys, k) ||
        (i < chord.length - 1 && !Object.hasOwn(modifiers, k)),
    )
  )
    throw Error("Unsupported shortcut");
  let mask = 0;
  const held = [];
  try {
    for (const k of chord) {
      mask |= modifiers[k] || 0;
      driver.key(keys[k][mac ? 0 : 1], true, mask);
      held.unshift(k);
    }
  } finally {
    for (const k of held) {
      mask &= ~(modifiers[k] || 0);
      driver.key(keys[k][mac ? 0 : 1], false, mask);
    }
  }
};
module.exports = driver;
