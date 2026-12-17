"""Local Windows helper. No files, network, credentials or input injection."""
import base64
import ctypes
import io
import json
import re
import sys
import unicodedata

from langchain_core.runnables import RunnableLambda
from PIL import ImageGrab


def normalize(text):
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())


def parse(request):
    text = request["text"].strip()
    text = re.sub(r"(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])", "", text)
    match = re.fullmatch(
        r"(?:请你?|請你?|麻烦你?|麻煩你?)?(?:你?帮我|你?幫我|给我|給我)?[，, ]*"
        r"(?:点击|點擊|单击|單擊|按一下|点开|點開|点|點)(?:一下|下)?\s*"
        r"(?:这个|這個|那个|那個)?\s*(.{1,48}?)\s*(?:吧|啊|呀)?[。！!]?"
        r"|(?:please )?click (?:the )?(.{1,48}?)[.!]?", text, re.I)
    if not match:
        return None
    label = (match[1] or match[2]).strip()
    if re.search(r"[，,、。!?？；;\n]|然后|然後|同时|接着|并且|之后|再点|再點|不要|\band\b", label, re.I):
        return None
    role = None
    suffix = re.search(r"(按钮|按鈕|链接|連結|标签页|標籤頁| button| link| tab)$", label, re.I)
    if suffix:
        part = suffix[1].lower()
        role = "button" if part in ("按钮", "按鈕", " button") else "tab" if part in ("标签页","標籤頁"," tab") else "link"
        label = label[:suffix.start()].strip()
    label = normalize(label.strip("“”「」\"'"))
    if not label or re.search(r"删除|刪除|支付|付款|发送|發送|购买|購買|提交|清空|发布|發佈|确认|確認|授权|授權|允许|允許|delete|send|publish|pay|buy|submit|allow|confirm",label):
        return None
    return label, role, request["controls"]


def resolve(parsed):
    if not parsed:
        return None
    label, role, controls = parsed
    indices = [i for i,(name,kind) in enumerate(controls)
               if kind in ("button","tab","link","menuitem") and
               (not role or role == kind) and normalize(name) == label]
    if len(indices) > 1:
        return "ambiguous"
    return indices[0] if indices else None


match_control = RunnableLambda(parse) | RunnableLambda(resolve)


def frame(request):
    # Capture and compress in memory outside LangChain callbacks.
    with ImageGrab.grab(include_layered_windows=False) as image, io.BytesIO() as buf:
        if any(abs(a-b)>2 for a,b in zip(image.size,request["size"])):
            return None
        image.thumbnail((2048,2048))
        image.save(buf, "JPEG", quality=91, subsampling=0)
        return base64.b64encode(buf.getbuffer()).decode("ascii")


def handle(line):
    obj = json.loads(line)
    if obj["op"] == "frame":
        return frame(obj)
    if obj["op"] == "match":
        return match_control.invoke(obj)
    return "ready"


if __name__ == "__main__":
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    sys.stdin.reconfigure(encoding="utf-8")
    for line in sys.stdin:
        try:
            print(json.dumps(handle(line)), flush=True)
        except Exception:
            print("null", flush=True)
        finally:
            del line
