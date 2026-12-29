# 参与贡献 (Contributing)

欢迎一起把 **像素蛋糕 Studio** 打磨成更好用的纯前端开源人像精修与商业调色工作台。

## 本地运行

项目零构建、零外部依赖，直接启动静态服务即可：

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

打开 http://127.0.0.1:8765/ 预览。

## 提交前自检

```bash
node --check engine.js && node --check app.js && node tests/verify_engine.js
```

请确保全部断言通过（目前为 `11/11 passed.`）。

## 重点欢迎贡献的方向 (Good First Issues / Roadmap)

- **WebGL2 / WebGPU 加速**：将 `processImage`、`warpImageBilinear` 与 `boxBlurRGBA` 迁移到 Fragment Shader，支持 4K/8K 原图无降采样实时预览。
- **自动人脸/姿态识别增强**：完善 MediaPipe `FaceLandmarker` (478 点) 与 `PoseLandmarker` (33 点) 的离线本地模型包选项与自动锚点映射精度。
- **局部消除与祛褶皱**：接入轻量 ONNX / WebGPU Inpainting 模型用于大面积杂物消除与服装祛褶皱。
- **预设生态**：完善 `PXCK1` 链接分享（URL Hash 自动载入）、社区预设库与更多商业色卡/曲线预设。
- **移动端与触控适配**：优化平板/触控笔压感与窄屏交互布局。

## PR 规范

- 保持核心引擎 `engine.js` 纯 JS、无强制外部依赖、可直接在 Node `vm` 测试中运行。
- 涉及参数结构变更时，同步更新 `createDefaultParams`、`cloneParams`、`isDefaultParams`、`SHORT_KEY_MAP` 及 `tests/verify_engine.js`。
- 每个 PR 尽量聚焦单一改动，并附带测试结果说明。
