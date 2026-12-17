// Match the whole instruction. A named control, condition or second action
// must not degrade into a click at the current cursor position.
const where =
  "(?:这里|这儿|此处|这个位置|当前位置|当前鼠标位置|鼠标(?:所在的?|当前的?|现在的?)?位置|光标位置|鼠标这(?:里|儿))";
const locationFirst = new RegExp("^(?:在|对)?" + where, "u");
const locationLast = new RegExp("[，,]?" + where + "(?:一下)?$", "u");
function pointerCommand(input) {
  const text = input
    .trim()
    .replace(/[ \t　]/gu, "")
    .replace(/[。！!.]+$/u, "")
    .replace(
      /^(?:请你?|請你?|麻烦你?|麻煩你?)?(?:你?帮我|你?幫我|给我|給我)?[，,]?/u,
      "",
    )
    .replace(/(?:吧|啊|呀|啦)$/u, "")
    .replace(/^按一下(?=这里|这儿|此处|当前位置|鼠标位置)/u, "点一下")
    .replaceAll("點", "点")
    .replaceAll("擊", "击")
    .replaceAll("雙", "双")
    .replaceAll("這", "这")
    .replace(/[裡裏]/gu, "里")
    .replaceAll("鼠標", "鼠标")
    .replaceAll("鍵", "键")
    .replaceAll("當", "当")
    .replaceAll("處", "处")
    .replaceAll("兒", "儿")
    .replaceAll("個", "个")
    .replace(/^(?:用)?(?:鼠标)?(左|右)键(?:单击|点击|点一下|点)/u, "$1击");
  const body = locationFirst.test(text)
    ? text.replace(locationFirst, "")
    : text.replace(locationLast, "");
  if (
    /^(?:鼠标)?(?:(?:点击|单击|左击)(?:一下|鼠标左键|左键|鼠标)?|点一下|点下|左键|按一下左键)$/u.test(
      body,
    ) ||
    (body === "点" && text !== body)
  )
    return { action: "click" };
  if (/^(?:鼠标)?(?:双击|连点两下|点两下)(?:鼠标左键|鼠标|左键)?$/u.test(body))
    return { action: "double_click" };
  if (
    /^(?:鼠标)?(?:右击|右键|点击右键|点右键|单击右键|点击鼠标右键|按一下右键)(?:一下)?$/u.test(
      body,
    )
  )
    return { action: "right_click" };
}
module.exports = { pointerCommand };
