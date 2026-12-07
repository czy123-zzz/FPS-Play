# NEON PURGE · 第一人称 Shader 射击

计算机图形学课程作业：基于 **Three.js (WebGL)** 的第一人称射击游戏。

核心亮点：**全部场景材质都是手写 GLSL 着色器**（顶点 + 片元程序），包含噪声表面扰动、
屏幕空间抗锯齿网格、菲涅尔边缘光、溶解消失、加色混合弹道拖尾；后端使用
**FastAPI + SQLite** 持久化玩家成绩。

![游戏画面](assets/gameplay.png)

---

## 一、快速开始（Windows）

需要先装好 **Python 3.9+**（安装时勾选 Add to PATH）。

### 1. 启动游戏

双击项目根目录的 `start-game.bat`，浏览器会自动打开：

```
http://127.0.0.1:5173/index.html
```

> 必须通过本地服务器访问，**不能直接双击 index.html**。
> 因为项目使用了 ES Module，浏览器的 file:// 协议会以 CORS 为由拦掉模块加载。

### 2. 启动后端（可选，用来存成绩）

双击 `backend/start-backend.bat`，它会自动 `pip install` 依赖并启动服务：

```
http://127.0.0.1:8000/docs     ← FastAPI 自动生成的接口文档
```

后端没启动也能正常玩，成绩会先记在浏览器 localStorage 里；
后端起来之后，新成绩会直接写进 `backend/scores.db`。

### 3. macOS / Linux

```bash
./start-game.sh              # 终端1：静态服务器
./backend/start-backend.sh   # 终端2：后端
```

---

## 二、操作方式

| 按键 | 功能 |
| --- | --- |
| W / A / S / D | 移动 |
| 鼠标 | 瞄准（点击画面锁定鼠标） |
| 鼠标左键 | 射击（按住连发） |
| R | 换弹（打空也会自动换弹） |
| Shift | 冲刺 |
| Esc | 暂停 / 解除鼠标锁定 |

玩法：敌人在场地边缘刷新，会**朝你移动**并在贴身时攻击。
每清完一波进入下一波，敌人数量、血量、速度都会提升。
连杀有得分倍率（最高 ×2.5），死亡后结算并上传成绩。

---

## 三、目录结构

```
.
├─ index.html               # 页面骨架 + HUD 布局 + importmap
├─ css/style.css            # HUD / 菜单样式
├─ src/
│  ├─ main.js               # 主循环、状态机、波次、射击判定
│  ├─ config.js             # 所有可调参数（速度、伤害、刷新数…）
│  ├─ player.js             # 第一人称控制器（位移 + 碰撞 + 后坐力）
│  ├─ weapon.js             # 枪械模型、换弹、射线检测
│  ├─ enemy.js              # 敌人 AI（追踪 / 分离 / 攻击 / 溶解死亡）
│  ├─ fx.js                 # 曳光弹、命中爆点对象池
│  ├─ world.js              # 天空、地面、立柱、边界环
│  ├─ hud.js                # HUD 数据绑定
│  ├─ api.js                # 后端请求 + 离线降级
│  └─ shaders/              # ★ 全部手写 GLSL
│     ├─ noise.js           # 3D Simplex Noise（公用代码块）
│     ├─ enemyMaterial.js   # 敌人：扰动 + 菲涅尔 + 溶解
│     ├─ groundMaterial.js  # 地面：双层网格 + 脉冲环
│     ├─ skyMaterial.js     # 天空：渐变 + 星云 + 星点
│     └─ fxMaterial.js      # 曳光弹 / 爆点光斑
├─ backend/
│  ├─ app.py                # FastAPI + SQLite 成绩服务
│  ├─ requirements.txt
│  └─ scores.db             # 运行后自动生成
└─ vendor/three/            # 本地 three.js（断网也能跑）
```

---

## 四、着色器实现说明（写报告可以直接用）

### 1. 敌人材质 `shaders/enemyMaterial.js`

- **顶点阶段**：用 3D Simplex Noise 对顶点沿法线方向做扰动
  `position + normal * snoise(position * 1.8 + time) * amp`，
  让低面数二十面体产生"沸腾"的有机物质感；溶解时扰动幅度随进度增大。
- **片元阶段**：
  - 菲涅尔项 `pow(1 - dot(N, V), 2.2)` 做边缘光，视线越掠射越亮；
  - 简易方向光 `dot(N, L)` 让棱面分明，避免糊成一个球；
  - 受击时 `mix(col, white, uHitFlash)` 做白闪；
  - **溶解**：噪声值低于 `uDissolve` 的片元 `discard`，
    并在阈值边界叠加橙色自发光，形成"被烧穿"的边缘。

### 2. 地面 `shaders/groundMaterial.js`

- 用 `fwidth()` 求屏幕空间导数，做**抗锯齿网格**：
  `abs(fract(p)-0.5)/fwidth(p)`，远处自动变淡，不会出现摩尔纹；
- 细网格（1m）+ 粗网格（10m）双层叠加；
- `mod(time, 48)` 让能量环从中心不断向外扩散。

### 3. 天空 `shaders/skyMaterial.js`

- 用归一化方向向量 `dir.y` 做三段渐变；
- Simplex Noise 生成缓慢流动的星云；
- 把方向量化到网格 `floor(dir * 260)`，用哈希命中率点亮星点，并按哈希相位闪烁。

### 4. 特效 `shaders/fxMaterial.js`

- 曳光弹：圆柱体沿 Y 拉伸，`uProgress` 控制"飞行"进度，
  头部 `smoothstep` 收束、尾部淡出，配合 `AdditiveBlending` 出光感；
- 命中爆点：径向 `smoothstep` 的亮核 + 光环，`uLife²` 衰减。

所有材质都是 `THREE.ShaderMaterial` + 原生 GLSL，没有使用任何贴图。

---

## 五、后端接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查，前端启动时探测 |
| POST | `/api/scores` | 提交成绩 `{name, score, wave, kills, accuracy}` |
| GET | `/api/scores?limit=10` | 排行榜（按分数倒序） |
| GET | `/api/stats` | 汇总数据：总局数 / 最高分 / 平均分 / 最高波次 |
| DELETE | `/api/scores/{id}` | 删除一条记录 |

数据表：

```sql
CREATE TABLE scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  wave INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  accuracy REAL NOT NULL,
  created_at TEXT NOT NULL
);
```

---

## 六、调试参数

在地址后面加参数可以跳过菜单，方便录屏 / 截图：

| 参数 | 作用 |
| --- | --- |
| `?autostart=1` | 跳过开始界面直接开局 |
| `?testenemy=1` | 正前方生成 3 只敌人，用于检查着色器 |
| `?autofire=1` | 自动连续射击，用于演示特效 |

例如：`http://127.0.0.1:5173/index.html?autostart=1&testenemy=1&autofire=1`

控制台里可以通过 `window.__game` 访问游戏对象（player / weapon / enemies / scene）。

---

## 七、推送到 GitHub

```bash
git init
git add .
git commit -m "feat: 初始化项目"

git remote add origin https://github.com/<你的用户名>/cg-fps-shader-game.git
git branch -M main
git push -u origin main
```

后续每改一个功能就提交一次，提交信息建议用 `feat: / fix: / docs:` 前缀，
这样贡献记录看起来很专业，也符合"提交次数越多加分越多"的评分点。

---

## 八、许可

课程作业项目，three.js 部分遵循 MIT License。