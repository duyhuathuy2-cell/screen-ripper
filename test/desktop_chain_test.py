import runpy
import unittest
from pathlib import Path

chain = runpy.run_path(str(Path(__file__).resolve().parents[1] / "app" / "desktop_chain.py"))["match_control"]


class NamedControlTest(unittest.TestCase):
    def match(self, text, controls):
        return chain.invoke({"text": text, "controls": controls})

    def test_exact(self):
        items = [["文件", "menuitem"], ["搜索", "button"]]
        self.assertEqual(self.match("请帮我点击“搜索”按钮。", items), 1)
        self.assertEqual(self.match("点击文件", items), 0)
        self.assertEqual(self.match("请你帮我按一下那个搜索按钮吧", items), 1)
        self.assertEqual(self.match("帮我 点一下 搜索 按钮", items), 1)
        self.assertEqual(self.match("麻烦你帮我点击一下这个搜索按钮", items), 1)
        self.assertEqual(self.match("給我點一下搜索按鈕", items), 1)

    def test_duplicate(self):
        items = [["搜索", "tab"], ["搜索", "button"]]
        self.assertEqual(self.match("点击搜索", items), "ambiguous")
        self.assertEqual(self.match("点击搜索按钮", items), 1)

    def test_rejections(self):
        items = [["搜索", "button"], ["删除", "button"]]
        for text in ["不要点击搜索", "点击搜索然后复制", "点击删除", "点击搜"]:
            self.assertIsNone(self.match(text, items))


if __name__ == "__main__":
    unittest.main()
