"""Access the default Windows multimedia output. No keyboard emulation."""
import ctypes as c
import hashlib
import json
import sys
import uuid

ptr = c.c_void_p
out = c.byref
ole = c.OleDLL("ole32")
ole.CoTaskMemFree.restype = None
ole.CoUninitialize.restype = None


def guid(value):
    return c.create_string_buffer(uuid.UUID(value).bytes_le)


def method(obj, slot, *arguments):
    table = c.cast(obj, c.POINTER(c.POINTER(ptr))).contents
    return c.WINFUNCTYPE(c.HRESULT, ptr, *arguments)(table[slot])


def main():
    request = json.loads(sys.stdin.readline())
    enumerator, endpoint, volume, name = ptr(), ptr(), ptr(), ptr()
    ole.CoInitializeEx(None, 2)
    try:
        ole.CoCreateInstance(guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), None, 1,
                             guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), out(enumerator))
        method(enumerator, 4, c.c_int, c.c_int, ptr)(enumerator, 0, 1, out(endpoint))
        method(endpoint, 5, ptr)(endpoint, out(name))
        device = hashlib.sha256(c.wstring_at(name).encode()).hexdigest()
        method(endpoint, 3, ptr, c.c_int, ptr, ptr)(
            endpoint, guid("5CDF2C82-841E-4546-9722-0CF74078229A"), 23, None, out(volume))

        def read():
            level, muted = c.c_float(), c.c_int()
            method(volume, 9, ptr)(volume, out(level))
            method(volume, 15, ptr)(volume, out(muted))
            return dict(device=device, level=level.value, muted=bool(muted.value))

        before = read()
        if "target" in request:
            target = request["target"]
            if before != request.get("before"):
                return dict(changed=True)
            if "level" in target and 0 <= target["level"] <= 1:
                method(volume, 7, c.c_float, ptr)(volume, target["level"], None)
            elif isinstance(target.get("muted"), bool):
                method(volume, 14, c.c_int, ptr)(volume, target["muted"], None)
            else:
                raise ValueError("Invalid target")
        return read()
    finally:
        if name:
            ole.CoTaskMemFree(name)
        for obj in (volume, endpoint, enumerator):
            if obj:
                method(obj, 2)(obj)
        ole.CoUninitialize()


if __name__ == "__main__":
    print(json.dumps(main()))
