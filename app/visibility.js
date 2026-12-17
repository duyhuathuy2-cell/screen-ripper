// Only restore a window we parked ourselves. User-initiated hides take priority.
class Visibility {
  constructor(win, workArea) {
    this.win = win;
    this.workArea = workArea;
  }
  // Automatic listening can hand focus back before the first paint on Windows.
  showOnReady(activate, listening, platform = process.platform) {
    if (platform !== "win32" || !listening) return activate();
    if (!this.parked && !this.win.isDestroyed() && !this.win.isVisible())
      this.win.showInactive();
  }
  park(point) {
    if (this.win.isDestroyed() || !this.win.isVisible() || this.win.isFocused())
      return false;
    if (this.workArea && !point) return false;
    if (point) {
      const b = this.win.getBounds();
      if (
        point.x < b.x ||
        point.y < b.y ||
        point.x >= b.x + b.width ||
        point.y >= b.y + b.height
      )
        return false;
      if (this.workArea) {
        const area = this.workArea(b);
        const y =
          point.y < area.y + area.height / 2
            ? area.y + area.height - b.height - 8
            : area.y + 8;
        if (point.y >= y && point.y < y + b.height)
          throw Error("Move 屏幕撕裂者 away from the target.");
        this.win.setBounds({ ...b, y });
        return true;
      }
    }
    this.parked = true;
    this.win.hide();
    return true;
  }
  // Temporarily reveal a bar we hid for capture. Hide it again before
  // rechecking the target, unless the user has taken focus.
  review(visible) {
    if (!this.parked || this.win.isDestroyed()) return;
    if (visible) this.win.showInactive();
    else if (!this.win.isFocused()) this.win.hide();
  }
  restore() {
    if (!this.parked) return;
    this.parked = false;
    if (!this.win.isDestroyed() && !this.win.isVisible())
      this.win.showInactive();
  }
}

function watchActiveWindow(win, onActive, intervalMs = 200) {
  const timer = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(timer);
      return;
    }
    if (!win.isFocused()) onActive();
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

function hasInputFocus(win, foreground) {
  if (!foreground) return win.isFocused();
  const handle = win.getNativeWindowHandle();
  return (
    foreground ===
    (handle.length === 8
      ? handle.readBigUInt64LE()
      : BigInt(handle.readUInt32LE()))
  );
}
module.exports = { Visibility, watchActiveWindow, hasInputFocus };
