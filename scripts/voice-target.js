const { app, BrowserWindow } = require("electron"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
app.setPath(
  "userData",
  fs.mkdtempSync(path.join(os.tmpdir(), "opensky-dummy-")),
);
let win;
app.commandLine.appendSwitch("force-renderer-accessibility");
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 300, height: 180, show: false });
  win.removeMenu();
  win.on("page-title-updated", (_event, title) => {
    if (
      /^(?:BUTTON-\d+|DOUBLE|RIGHT|HOVERCLICK|MIXED|DICTATED|ENTERED|UNEXPECTED_KEY)$/.test(
        title,
      )
    )
      console.log(title);
  });
  await win.loadURL(
    "data:text/html;charset=utf-8," +
      encodeURIComponent(`<title>Opensky disposable test window</title>
    <p>Opensky click test</p>
    <style>#cross{position:fixed;top:2px;left:220px;width:48px;height:32px;text-align:center;background:#ccc}#cross:hover{color:white;background:#d00}</style>
    <div id="cross" onclick="document.title='HOVERCLICK';this.remove()">×</div>
    <button style="font-size:20px;width:120px" onclick="document.title='BUTTON-'+(++window.clicks);this.style.background='green'">搜索</button>
    <button style="font-size:20px;width:120px" onclick="document.title='BUTTON-'+(++window.clicks);this.style.background='orange'">测试</button>
    <input id="sample" autofocus>
    <script>
      const field=document.querySelector("#sample");
      field.oninput=()=>{
        if(field.value==="AbC 123，测试")document.title="MIXED";
        if(field.value==="你好世界")document.title="DICTATED";
      };
      field.onkeydown=e=>{
        if(e.key==="Enter") {
          e.preventDefault();
          document.title=field.value==="你好世界"?"ENTERED":"UNEXPECTED_KEY";
        }
      };
      window.clicks=0;
      const button=document.querySelectorAll("button")[1];
      button.ondblclick=()=>document.title="DOUBLE";
      button.oncontextmenu=event=>{event.preventDefault();document.title="RIGHT"};
    </script>`),
  );
  win.on("closed", () => {
    console.log("CLOSED");
    app.quit();
  });
  win.show();
  win.focus();
  await win.webContents.executeJavaScript(
    'document.querySelector("#sample").focus()',
  );
  const { x, y } = win.getContentBounds();
  console.log("CROSS " + JSON.stringify({ x: x + 244, y: y + 18 }));
  const point = await win.webContents.executeJavaScript(
    "(()=>{const b=document.querySelectorAll('button')[1].getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()",
  );
  console.log(
    "POINT " +
      JSON.stringify({
        x: Math.round(x + point[0]),
        y: Math.round(y + point[1]),
      }),
  );
  console.log(
    "HWND " + win.getNativeWindowHandle().readBigUInt64LE().toString(),
  );
});
setTimeout(() => app.exit(2), 65000).unref();
