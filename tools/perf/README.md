# 小院原生呈现复测

使用当前主工作区的 5173 开发渲染页，不启动项目主进程。工具在 macOS 的可用外接屏优先创建
一个临时可见 Electron 窗口；窗口不抢焦、不接收鼠标点击、不置顶。**仅在空闲显示器上运行**，
不要与其它 GPU 测试／浏览器截图并行。无需安装依赖、重启 dev 或打开真实用户档案。

从仓库根目录执行；测试窗口使用独立临时 userData、内存分区及固定晴天，不允许外部请求：

```zsh
D=$(mktemp -d /tmp/pet-present.XXXXXXXX)
E=apps/desktop/node_modules/.bin/electron
P=tools/perf/native-presentation.cjs
run() {
  local run_name=$1 fixed=$2 plan=$3
  PRESENTATION_PROBE=1 OUT="$D" RUN="$run_name" FIXED="$fixed" PLAN="$plan" MS=4600 \
    "$E" "$P" > "$D/$run_name.jsonl" 2> "$D/$run_name.err"
}
run fixed1 1 'home/base,kunpeng/base,studio/base,studio/cloud-reuse,studio/shadow-reuse,studio/tune' &&
run fixed2 1 'studio/shadow-reuse,studio/tune,studio/cloud-reuse,studio/base,kunpeng/base,home/base' &&
run fixed3 1 'kunpeng/base,home/base,studio/cloud-reuse,studio/base,studio/tune,studio/shadow-reuse' &&
run default1 0 'home/base,kunpeng/base,studio/tune,kunpeng/base' &&
python3 tools/perf/summarize-presentation.py "$D" fixed1 fixed2 fixed3 default1 > "$D/summary.json"
```

- 默认需要能完整放下 1920×1080 内容区的 60Hz、DPR ≥1.5 屏。固定档每段核对实际缓冲
  2880×1620；没有足够屏幕时可改 `SIZE=1280x820` 并单列结果，不混入高像素样本。
- `FIXED=1` 只在试验窗口收到的本地代理响应中停用降档。只对工坊的单项对照复用上一张
  云海纹理或阴影图；诊断中它们可能暂时与动作不同步，不作上线策略。默认档组仍运行原始代码。
- 按同一 renderer PID 和两端标记取样，用 Viz 的呈现反馈与 renderer 提交终点按时间戳匹配并去重；
  不把 RAF 或绘制提交数当屏幕呈现。呈现长间隔阈值为 1.5 个刷新周期（约 25 ms）。
  不是外置采集卡测得的物理像素，也不支持将分段 GPU 数据相加。测试断言失败就保留原日志，不发布汇总。
