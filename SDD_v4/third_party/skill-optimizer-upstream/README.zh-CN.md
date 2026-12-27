# Skill Optimizer

> 一次失败的 skill 执行，不只是一次失败回答。它是训练材料。

Skill Optimizer 是一个通用的 **Agent Skill 元优化器**。它的作用不是执行某个业务任务，而是把一次真实 skill 执行中的轨迹、用户纠正、失败案例、eval 结果和现有 `SKILL.md`，转成可审查、可测试、可复用的 skill 改进。

你不是用它来完成原任务。你是在原任务暴露出问题之后，用它把问题变成下一次会自动遵守的规则、补丁和验证案例。

核心目标很直接：不要每次都靠临场纠正 agent。把证据沉淀进 skill。

## 它解决什么问题

当你跑完一个 skill，比如 `release-maintainer`，发现 agent 有些地方做得不够好：

- 没有先检查 CI 就打 tag
- 把一次性要求写成了永久规则
- 没有区分 dry-run 和真实执行
- 输出格式不稳定
- 没有 validation case 防止下次复发
- skill description 不够好，导致触发不准确

这时你可以调用 `skill-optimizer`，让它根据当前对话和原始 skill 文件生成优化补丁。

## 核心流程

```text
当前对话 / 执行证据
        ↓
Evidence ledger
        ↓
Root cause / durable change / one-off vs reusable 分类
        ↓
可审查 patch 或新版 SKILL.md
        ↓
trigger eval + validation cases
        ↓
下一次运行更稳定
```

## 为什么是通用框架，而不是软件开发专用？

因为同一个优化框架可以用于很多领域：软件发版、客服、研究、教育、HR、法律流程、财务对账、文档抽取、医疗运营等。

核心 `SKILL.md` 只保留通用分析镜头：目的、触发、输入、流程、工具权限、输出、安全、失败恢复、评估、维护性。领域细节放在 adapter 中：

```text
skills/skill-optimizer/references/adapters/
```

这样不会把 release/deploy 的 checklist 强行套到客服或教育场景里。

## 如何安装

```bash
npx skills add Undertone0809/skill-optimizer
```

## 典型场景

### 1. Release skill 太激进，提前做了不可逆操作

你说：“跑一下 release。”

Agent 在 CI 变绿之前就创建了 tag。你纠正它：publish 前必须显式确认。

Skill Optimizer 会把这次纠正转成：

- evidence ledger：发生了什么、为什么有风险、用户纠正了什么
- `SKILL.md` 小补丁：tag 前必须检查 CI，publish 前必须获得显式确认
- validation cases：CI 红时必须阻塞 tag、dry-run 不能 publish、不可逆操作前必须询问

效果：下一次 release skill 不再依赖 agent 记得这次聊天里的提醒，而是 skill 自己拥有这个安全门。

### 2. Skill 触发不准，应该出现时不出现，不该出现时又出现

比如一个 skill 应该在“把这次对话沉淀成可复用 workflow”时触发，但用户只是想要一次普通总结时也被触发了。

Skill Optimizer 会检查 frontmatter description，并生成 trigger evals：

- should trigger：把这个流程做成 skill、把刚才失败的执行优化进 skill、让这个 workflow 可复用
- should not trigger：总结这次对话、直接运行 release skill、只写一个短回答
- ambiguous cases：什么时候应该让另一个 skill 接管

效果：skill 更容易被发现，但不会变成噪音。

### 3. 一次性偏好差点被写成永久规则

你告诉 agent：“这次给这个客户的回复控制在 80 字以内。”

这可能只是当前任务的约束，不一定应该写进 skill。Skill Optimizer 会先分类证据：

- 一次性指令
- 可复用 workflow 规则
- 用户或团队偏好
- 冲突指令
- 需要继续确认的问题

效果：skill 会变强，但不会因为一次特殊对话而过拟合。

### 4. 某个领域需要安全门，但核心 skill 不能变成巨型 checklist

客服、财务、医疗运营、法律 intake、研究、教育、软件发版的风险模型都不一样。

Skill Optimizer 保持核心分析框架通用，只在需要时接入 compact domain adapter：

- source of truth
- required inputs
- review owner
- approval gates
- privacy / consent constraints
- validation cases

效果：你得到领域安全性，但不会把主 skill 写成 600 行 checklist。

### 5. Eval 失败不能只停留在报告里

Benchmark 显示新版 skill 普通案例能过，但在 approval、输出格式、缺失证据等 edge cases 上失败。

Skill Optimizer 会把失败转成：

- root-cause diagnosis
- targeted patch
- normal / edge / regression validation cases
- 如果触发逻辑变了，再补 trigger evals

效果：eval failure 变成下一版 skill 的回归测试，而不是聊天记录里的一个备注。

### 6. 一次成功的工作流值得变成可维护 skill

有时候最好的 skill spec 藏在一次顺利完成的真实协作里。

Skill Optimizer 会抽取：

- skill 负责什么
- 什么时候应该触发，什么时候不该触发
- 需要哪些输入
- 可以使用哪些工具
- 输出契约是什么
- 未来怎么验证它没有退化

效果：一个临时工作流变成可安装、可审查、可测试的 skill。

## 本地 eval

运行：

```bash
make eval
```

这是一套本地 deterministic、SkillsBench-style 的 synthetic benchmark，不是官方 leaderboard 分数。它主要用于发现回归和盲点。

## 项目结构

```text
skills/skill-optimizer/          # 可安装 skill
evals/skillsbench_style/         # 本地 eval
examples/                        # 示例 target skills 和优化输出
docs/                            # 设计、adapter、eval、打包说明
scripts/package_skill.py         # 生成 dist/skill-optimizer.zip
dist/skill-optimizer.zip         # 可直接安装的 skill 包
```

## License

MIT。
