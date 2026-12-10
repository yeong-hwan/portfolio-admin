// 토스증권 + 포트폴리오 대시보드를 한 창에 묶는 데스크톱 앱.
// ⌘1 토스증권 · ⌘2 포트폴리오 · ⌘3 적립식 매수 (탭바 클릭도 가능)
const { app, BrowserWindow, WebContentsView, Menu, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');

const TAB_BAR_HEIGHT = 38;
const DASH_URL = 'http://localhost:5173';
const TOSS_URL = 'https://www.tossinvest.com';
const PROJECT_DIR = path.join(__dirname, '..', 'portfolio-admin');

// 탭 정의: 1 = 토스증권(별도 뷰), 2·3 = 대시보드 뷰 재사용 + 해시로 내부 탭 전환
const TABS = [
  { label: '토스증권', view: 'toss' },
  { label: '포트폴리오', view: 'dash', hash: '#portfolio' },
  { label: '적립식 매수', view: 'dash', hash: '#dca' },
];

let win, tossView, dashView, barView;
let current = 0;

function serverUp() {
  return new Promise((resolve) => {
    const req = http.get(DASH_URL, { timeout: 1500 }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function ensureServer() {
  if (await serverUp()) return true;
  // 로그인 셸로 npm 실행 (launchd/Finder 실행 시 PATH 보정)
  spawn('/bin/zsh', ['-lc', `cd ${JSON.stringify(PROJECT_DIR)} && npm run dev >> /tmp/portfolio-dev.log 2>&1`], {
    detached: true,
    stdio: 'ignore',
  }).unref();
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await serverUp()) return true;
  }
  return false;
}

function layout() {
  const [w, h] = win.getContentSize();
  barView.setBounds({ x: 0, y: 0, width: w, height: TAB_BAR_HEIGHT });
  const bounds = { x: 0, y: TAB_BAR_HEIGHT, width: w, height: h - TAB_BAR_HEIGHT };
  tossView.setBounds(bounds);
  dashView.setBounds(bounds);
}

function selectTab(i) {
  current = i;
  const t = TABS[i];
  tossView.setVisible(t.view === 'toss');
  dashView.setVisible(t.view === 'dash');
  if (t.view === 'dash') {
    dashView.webContents.executeJavaScript(
      `if (location.hash !== '${t.hash}') { location.hash = '${t.hash}'; } undefined`,
    ).catch(() => {});
  }
  win.setTitle(`${t.label} — Toss Portfolio`);
  barView.webContents.send('tab-changed', i);
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 1000,
    title: 'Toss Portfolio',
    backgroundColor: '#0a0a0a',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });

  // 탭바 (창 자체 콘텐츠)
  barView = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  barView.webContents.loadFile(path.join(__dirname, 'tabbar.html'));

  // 토스증권: 영구 세션 파티션 (로그인 유지)
  tossView = new WebContentsView({
    webPreferences: { partition: 'persist:toss' },
  });
  tossView.webContents.loadURL(TOSS_URL);
  tossView.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  dashView = new WebContentsView({
    webPreferences: { partition: 'persist:dash' },
  });

  win.contentView.addChildView(tossView);
  win.contentView.addChildView(dashView);
  win.contentView.addChildView(barView);

  layout();
  win.on('resize', layout);

  const ok = await ensureServer();
  dashView.webContents.loadURL(ok ? `${DASH_URL}/#portfolio` : `data:text/html,<body style="background:#0a0a0a;color:#a3a3a3;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh">서버(:5173)를 시작하지 못했습니다. /tmp/portfolio-dev.log 확인 후 앱을 재시작하세요.</body>`);

  selectTab(0);

  const menu = Menu.buildFromTemplate([
    { role: 'appMenu' },
    {
      label: '탭',
      submenu: [
        ...TABS.map((t, i) => ({
          label: t.label,
          accelerator: `CommandOrControl+${i + 1}`,
          click: () => selectTab(i),
        })),
        { type: 'separator' },
        {
          label: '현재 탭 새로고침',
          accelerator: 'CommandOrControl+R',
          click: () => (TABS[current].view === 'toss' ? tossView : dashView).webContents.reload(),
        },
        {
          label: '뒤로',
          accelerator: 'CommandOrControl+[',
          click: () => {
            const wc = (TABS[current].view === 'toss' ? tossView : dashView).webContents;
            if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
          },
        },
      ],
    },
    { role: 'editMenu' },
    { role: 'windowMenu' },
  ]);
  Menu.setApplicationMenu(menu);
}

ipcMain.on('select-tab', (_e, i) => selectTab(i));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
