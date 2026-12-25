# Changelog

本文件是 **D5 的变更说明**，由 AI 生成、本人核验；状态为「已由本人完成本地核验与 commit」。实际运行结果、截图位置与 commit 信息由本人据实补记。

## [Unreleased] — 2026-12-23 · D5 系统实施

### 改动文件

| 文件 | 性质 | 改动摘要 |
| --- | --- | --- |
| `05-实施成果/classflow.js` | 改进后的既有主程序 | A1 纯函数校验、行号/重复/缺省/汇总与预览反馈；A5 五类脱敏快照、CSV 派生、本地 mock 与自建测试仓归档编排、幂等/重试/pending；M5 写前白名单与旧上传改造；A3/M4 的界面接入；FR-12 可选客户端函数。保留原名单、考勤、互动、答题、练习入口。 |
| `05-实施成果/classflow-cloud.js` | 改进后的既有云端适配层 | 删除固定明文教师码与明文比较；加入仅内存的本地 mock API-11/12/13，用于流程演示；教师管理守卫不再只看 role；停用旧 API-07 直连写，接入 API-13 与去重所需 `sid_` 假名；不新增依赖。 |
| `05-实施成果/test_parse.js` | 本期新增测试 | A1 纯 Node 断言脚本：合法数据不误伤、重复高亮/原行号、追加去重、非法格式、专业缺省、汇总守恒、JSON 记录序号。 |
| `05-实施成果/test_archive.js` | 本期新增测试 | A5/FR-10/FR-12 与白名单的本地脚本：五类快照/信封/脱敏/聚合、CSV、幂等、模拟 409 成功与耗尽 pending、不泄 PAT。 |
| `05-实施成果/test_security.js` | 本期新增测试 | A3/M4 本地 mock 脚本：无明文比对、无 grant 拒绝、一次性码 granted/used/expired/invalid、TTL、重放、唯一 created/duplicate、API-07 停用。 |
| `05-实施成果/run_checks.js` | 本期新增检查入口 | 静态扫描 + 调用上述本地测试；不含真实云端/LLM/生产请求。 |
| `05-实施成果/实现说明.md` | 本期新增文档 | 逐项说明任务 A/B/C、FR/模块/TC、改动前后、兼容性、待本人核验事项与 AI 交互记录。 |

### 改动原因

- **A1（FR-01、FR-02；A1 两模块；任务 A 第 1 项）：** 原 `parseRosterText` 不校验格式，重复学号在 `confirmImport` 中静默跳过，空专业保持空，成功页只报新增数。改为纯分析函数可见定位、可解释跳过、专业缺省「未填写」和「成功 N / 跳过 M」。
- **A5（FR-06、FR-07、FR-08；A5 三模块；任务 A 第 2 项）：** 原上传只写 `选课名单.json`，云互动/本地考勤未形成可追溯文本。增加五类 JSON 快照、固定脱敏、`snapshotKey/payloadDigest/baseSha` 幂等编排、409 重取合并、总尝试 ≤3、失败本地 pending，且只写自建测试仓或本地 mock。
- **A3（FR-03、FR-04；A3 两模块；任务 A 第 3 项/加分）：** 原 `CFG.teacherCode` 明文与 `checkTeacherCode` 本地比较可被读取和重放；`role` 可自报。改为测试环境一次性码本地 mock 流程、UI 明示非生产，真实服务端仍待核实。
- **M4（FR-05、M4 模块；必做公平机制）：** 原 `submitAnswer` 无学号无幂等、统计按行数。停用旧直连写，UI 调 API-13 mock 返回 created/duplicate，统计仅按 `sid_` 稳定假名去重；真实数据库部分唯一索引仍按 D4 待建、未执行。
- **M5（FR-09、M5 模块；必做红线）：** 原 `GH_API` 写死 `DSDH-Python/ISAD@main`。删除该写目标，`guardWriteTarget` 对生产硬拒绝、未知拒绝、默认只允许本地 mock；所有保留的 GitHub 写，包括旧上传包装，先过门禁，PAT 不落盘。
- **Should/Could 配套：** FR-10 客户端 CSV 派生、FR-11 可重复检查入口、FR-12 独立可复算随机点名纯函数，供加分与后续验收；不改变 A1+A5 的核心范围。

### 验证命令

在 `05-实施成果/` 目录由本人用已安装的 Node.js 逐条执行：

```powershell
node --check classflow.js
node --check classflow-cloud.js
node test_parse.js
node test_archive.js
node test_security.js
node run_checks.js
```

### 结果（本人实测）

| 验证项 | 实际结果（本人实测） | 证据位置 |
| --- | --- | --- |
| `node --check` 双文件 | 均退出码 0、无语法错误输出 | `阶段二核验截图/实施成果（一）.png`、`实施成果（二）.png` |
| `test_parse.js` | 退出码 0，9 passed | `阶段二核验截图/实施成果（一）.png`、`实施成果（二）.png` |
| `test_archive.js` | 退出码 0，10 passed；仅本地 mock 与假 fetch，不连接真实云端 | `阶段二核验截图/实施成果（一）.png`、`实施成果（二）.png` |
| `test_security.js` | 退出码 0，7 passed；不证明真实服务端原子消费/RLS/唯一索引已生效 | `阶段二核验截图/实施成果（一）.png`、`实施成果（二）.png` |
| `run_checks.js` | SUMMARY: 全部检查通过（1 项 SKIP：未同目录放 D2–D4） | `阶段二核验截图/实施成果（一）.png`、`实施成果（二）.png` |
| 真实自建 GitHub 测试仓写入 | 未验证（本地为 mock，留待 D6 在获批测试环境补验） | — |

### 数据留存口径（FR-06/07/08、FR-10）

- **路径：** `data/classrooms/<classroomId>/archive-index.json` 与 `data/classrooms/<classroomId>/snapshots/<snapshotKey>/` 下的 `roster.json`、`attendance.json`、`danmaku.json`、`questions.json`、`answers_summary.json`；`<snapshotKey>` = `v1--<classroomId>--<YYYYMMDD>--<sessionSeq>`（Asia/Shanghai 日期、01–99 两位序号）。仅自建测试仓库/本地 mock；生产 `DSDH-Python/ISAD@main` 永远拒绝。
- **格式：** 五类 UTF-8 JSON 是权威载体；6 字段共同信封（`schemaVersion/kind/classroomId/snapshotKey/generatedAt/records`，当前 `schemaVersion="1.0"`）；`archive-index.json` 记录 `snapshotKey/payloadDigest/fileDigests/generatedAt/committedAt`。脱敏 CSV（`roster.csv`、`attendance.csv`、`answers_summary.csv`）仅由同一 JSON 快照在客户端派生，JSON 优先，不新增网络 API。
- **字段与隐私：** 名册只留 `studentPseudonym`（学号 UTF-8 SHA-256 十六进制前 8 位）、`nameMasked`（首字符+`*`）、`major`；考勤 `studentPseudonym/status` 不含备注；弹幕 `messageSeq/content/visible/createdAt` 不含昵称；题目 `questionSeq/stem/options/answerIndex/explanation/published/createdAt/updatedAt`；答卷仅 `questionSeq/validRespondentCount/optionCounts/optionRatios/invalidLegacyRowsExcluded` 聚合，原始 `choice` 明细 0 行。原始学号↔假名映射不入公开仓。
- **频率：** 每次课堂结束由教师显式触发一次封存，不随 2000 ms 轮询逐条写仓；同课堂同日补档用新 `sessionSeq`；409/网络失败重试或补传 pending 必须沿用同一 `snapshotKey`、`payloadDigest`、`generatedAt`，不生成新 key。

### 建议的语义化 commit（由本人本地执行，本人已执行）

以下文案可按本人实际改动拆分或合并后选用；本次按第 1、2 条合并后执行：

1. `feat(classflow): 增加名单学号校验与导入汇总`
2. `feat(classflow): 实现五类脱敏快照与幂等归档编排`
3. `feat(classflow-cloud): 改造一次性教师码与唯一作答契约`
4. `test(classflow): 增加解析、归档与本地安全流程检查`

本次执行的 commit 说明为 `feat(classflow): 增加名单学号校验与导入汇总，实现五类脱敏快照与幂等归档编排`；哈希、日期与命令输出以 `git log --oneline` 为准；原引用的 `commit记录.png` 未随交付目录提供，不能作为证据引用。不要将本 CHANGELOG 的预期结果改写成未经核验的事实。