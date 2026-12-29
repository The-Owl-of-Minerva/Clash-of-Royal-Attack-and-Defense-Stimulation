# Defense Lab · 最优解分析页

[返回项目 · README](../README.md)　·　[Streamlit 入口 · App](../streamlit_app.py)　·　[English](#english)

## 中文

GitHub 上展示的是本地运行截图。要交互式调整出牌和时机，使用完整仓库，在根目录执行下方命令。默认加载两份内置权重，无需训练、游戏账号或 GPU。

```bash
python -m pip install -r requirements.txt
python -m streamlit run streamlit_app.py
```

### 四波规划

![四波规划，开局 6 费，穷举 163 条合法路线，比较标准与加练模型](planner.png)

先试「留炮防猪」。起手是野猪骑士、火枪手、加农炮和火球。第一波弓箭手只要交加农炮就能无伤，但下一波正好是野猪。先交火球就能把加农炮留给下一波。**先独立选好首牌，再把「逐波拆解」切到自己的选择。** 顶部保留全局最优解，下面的四张卡和圣水曲线随选择变化。固定第一手后，程序会按同一目标找出后续最优解。

| 默认案例 | 出牌顺序 | 总塔伤 | 花费 |
| --- | --- | ---: | ---: |
| 全局规划、标准 Double DQN | 火球 → 加农炮 → 滚木 → 火枪手 | 0 | 13 |
| 首波不出牌，后续最优 | 不出牌 → 加农炮 → 滚木 → 火枪手 | 224 | 9 |
| 加练 Double DQN | 火枪手 → 加农炮 → 滚木 → 火球 | 880 | 13 |
| 首波加农炮，后续最优 | 加农炮 → 火球 → 滚木 → 火枪手 | 951 | 13 |
| 逐波贪心 | 加农炮 → 火枪手 → 滚木 → 火球 | 1,514 | 13 |

贪心路线损失的 1,514 点中，有 951 点在首波交掉加农炮时就无法避免。若第二波改用火球，第四波留给火枪手，还能少掉 **563 点**。这些结果只适用于图中的输入。全局规划看得到后面三波，模型看不到。标准模型刚好选中最优解，不能据此判断它在其他题上更好。跨组表现见[配对实验](../README.md#results)。

- **修改题目**　可换每波的进攻牌、守牌生效秒数和前三波回费。每波结束后只保留塔血、圣水和牌序。四波之间不保留单位。每波最多打一张，不出牌保留原手牌。出牌后队首补到原位置，已用的牌排到队尾。
- **调整卡组**　在「自训模型与卡组」按顺序选八张固定费用的牌。前四张为起手，后四张按顺序补入。卡组或情境超出某个模型的适用范围时，会说明跳过原因，穷举仍可用。
- **更换目标**　选择「保塔与回报」。按最低塔伤排序的最优解损失 1,822 点，按最高折扣回报排序则损失 2,800 点。二者都花 9 费。回报会奖励每个无伤波次，因此更高的回报可能伴随更高的总塔伤。
- **查看过程**　展开页面底部的计算依据，查看每波手牌、下一张、剩余塔血、即时回报，以及各首牌的最佳后续。圣水折线按出牌和回费事件绘制，横轴不代表实际秒数。

### 单波时机

![单波时机，野猪骑士对经典速猪八卡，显示 41 档塔伤和有效时间窗口](timing-dashboard.png)

选择「单波时机」。默认用一座公主塔支援，允许建筑拉扯，预算 5 费。对野猪骑士，3 费加农炮在 **0.5 秒生效**时，即使早晚浮动 0.2 秒，0.3 到 0.7 秒的五档也都无伤。目标值选在 0.2 到 0.8 秒之间，整个浮动区间同样无伤。图中显示的是生效时刻，手指点下去的时刻还需扣除部署等延迟。

防守候选可选经典八卡、自选守牌或全部 124 张基础卡。默认塔火下，61 种进攻有完整的不出牌时序。只有费用足够、守牌及时生效且结算完整的窗口才能进入排名。灰格和排除列表会标明不可用的结果。热图展示前 12 项，完整排名在下方。展开排除列表可检查未纳入的牌。

在 0–4 秒内每 0.1 秒取一档。目标时间范围约束窗口中心，半径可设为 0–0.5 秒。各档等权，按下面的元组从左至右比较。$p_0$ 是无伤档位占比，$D_{\max}$ 和 $\bar D$ 是窗口内的最坏及平均塔伤，$C$ 是费用。

$$
(a^\star,t^\star)\in\arg\min_{(a,t)\ \mathrm{eligible}}^{\mathrm{lex}}
\left(-p_0(a,t),D_{\max}(a,t),\bar D(a,t),C(a)\right).
$$

同一张牌若有多个并列最优时机，保留所有区间并展示最宽区间的中点。等宽取早，半档向前取整。不出牌单独计算一次，不计赚费。五档无伤表示规则模型在这五个点上都得到零塔伤。评估人类实战成功率还需要按版本和条件收集录像。

### 模型、导出与部署

在「自训模型与卡组」上传[服务器训练](server.md)导出的 `sequence-policy.json`，最大 5 MiB。上传模型的卡组和折扣系数用作默认条件，所有路线用相同折扣评分。上传失败会提示原因并使用内置模型。托管后，文件会发送到运行 Streamlit 的服务器。网页不会主动把模型权重写入磁盘或导出报告。切换分析模式或恢复默认条件前，请下载需要保留的结果。

| 下载文件 | 内容 |
| --- | --- |
| `four-wave-plan.json` | 输入、所有终止路线、当前选择、模型轮次和适用性。`selectedRank` 与 `networks[].rank` 从 1 开始，对应 `plans[rank-1]` |
| `four-wave-plan.csv` | 按所选目标排序的所有路线。`PASS` 表示主动跳过，空白表示已经结束 |
| `defense-timing.json` | 攻守条件、各卡最优时机、所有并列结果、逐档塔伤与排除原因。时间字段 `tick`、`radius` 等以 0.1 秒为单位 |
| `defense-timing.csv` | 每个候选含不出牌各一行，包含 41 个秒数列。空白表示缺少可用结果，数值 0 表示无伤 |

以后部署时使用分支 `main`、入口 `streamlit_app.py` 和根目录的 `requirements.txt`。本地验证使用 Python 3.12。保留 `dashboard/`、`training/`、`coach/` 与 `.streamlit/config.toml`。独立训练压缩包只用于训练。网页使用规则估算和模型推理，启动时不会触发训练。

## English

The two screenshots above were captured from the local Streamlit app. Run the commands at the top from a full checkout. The dashboard uses Chinese labels. On a phone, open the sidebar with the arrow in the upper left.

**Four waves (四波规划).** Start with 留炮防猪. For the given attacks, hand, effective times and recovery schedule, the planner enumerates 163 legal terminal paths. The recommended defense costs 13 elixir against 15. Choose 首波 · 加农炮 in the route menu to commit to Cannon on wave one. The top panel retains the global answer. The selected route and elixir chart show the best continuation under that constraint. HP, elixir and deck order persist. Units do not carry over.

The standard policy matches the zero-damage plan on this example. The intensive policy loses 880 HP. Opening with Cannon forces at least 951 damage, while greedy play loses 1,514. Replanning after that opening saves 563 HP. The planner has advance knowledge of the schedule. The learned policies use current observations only. To see the difference between minimizing damage and maximizing discounted return, switch to 保塔与回报 and change the objective.

**Timing (单波时机).** Sweep the classic hand, a custom pool or the 124-card catalog at 41 effective delays. At the default tower setting, 61 attacking cards have complete pass baselines. Eligible windows must lie entirely inside 0–4 s and have valid outcomes at every tick. Rank by clean fraction, worst damage, mean damage and cost. The widest tied interval supplies the suggested midpoint. Against Hog Rider, a 0.5 s target with ±0.2 s variation covers five clean ticks. A tick denotes activation, not the time of the tap. These are rule estimates. The fraction of clean ticks does not measure a player's live success rate.

**Model comparison and downloads.** Expand 自训模型与卡组 to upload a [Python export](server.md) named `sequence-policy.json` up to 5 MiB. The uploaded deck and discount set the defaults. Each compatible model is evaluated under the same conditions. A remote host receives the upload. Reports omit the network weights. The four-wave JSON contains all routes and one-based ranking references. The timing JSON uses tenths of seconds. CSV files contain every route or all 41 timing columns per candidate. Blank timing cells have no supported outcome.

**Hosting later.** Use branch `main`, root entry point `streamlit_app.py` and root `requirements.txt`. Python 3.12 was used locally. Keep the full checkout including both bundled models and the existing training modules. The dashboard runs inference and planning on CPU. Training remains a separate process.

```bash
python -m unittest discover -s tests_dashboard -p "test_*.py" -v
```
