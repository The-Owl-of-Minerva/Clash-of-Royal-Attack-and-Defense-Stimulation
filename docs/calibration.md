# 录像校准 · Replay calibration

[返回 README](../README.md) · [数学定义 · Equations](../README.md#methods) · [English](#english)

给定一次实际防守，先用原始规则估计塔伤，再问一个更小的问题。如果每个打点都统一移动少许，预测在另一场对局里会不会更准？本模块估计一个全局时间偏移量，不修改单防规则或神经网络。

## 先看一个容易误解的例子

在「单防计算」下方展开「录像校准」，点「查看合成示例」。示例由四局八条假设观测组成，和个人记录隔离。点击「回到我的记录」退出。也可以在项目根目录运行 `node scripts/calibrate.js --demo`，无需准备任何文件。

| 评估方式 | 平均绝对误差（塔血） | 预测无伤但实际有伤 |
| --- | ---: | ---: |
| 不加偏移 | 158.500 | 4 / 6 |
| 全部数据拟合，仍在原样本评价 | 39.625 | 1 / 3 |
| 逐局留出，每次重新拟合 | 79.250 | 1 / 2 |

示例中，+0.1 秒和 +0.2 秒给出相同的最小误差。按约定选离零更近的 +0.1 秒。留出 D 局时，其他三局给出的最佳偏移变为 +0.2 秒。误判无伤比例的分母也从六条变为两条，解读时要同时看分子和分母。以上数字只用于展示算法，不能证明实际玩家会得到同样的改善。

## 怎样采集一条可比较的记录

1. 选择同版本、11 级基础卡、满血普通公主塔的一波单防。单独的进攻牌和防守牌以外，不能混入其他单位、额外法术或反打。用预先定好的筛选条件连续记录，避免只记失误。
2. 在「单防计算」选好牌和场景，例如单塔支援、建筑可拉扯、3.5 格接敌。看录像核对塔火、冲锋与范围覆盖。
3. 进入「录像复盘」，载入原速录制的视频。可以慢放，标记攻方首次进入塔射程或塔边落地的时刻，再标记守牌实际生效的时刻。不要把按下按钮当成生效时间。
4. 点击「去校准」。若已填主攻、法术和其他伤害三项，页面会预填合计。核对是否对应同一波的同一座塔，避免重复统计。也可直接手动输入档位和塔伤。未知项不能当成零。
5. 用匿名局号如 `M01`。同一局的不同波次复用一个局号，不同局使用不同编号。记录后可点击卡名还原条件。误填时先核对原始录像，删除错误行并重新记录。
6. 核对留出误差、误判无伤条数和最容易出错的对局。可用记录至少来自两局时才报告留出指标。若留出误差没有改善，继续保留原始时机。无需把所有偏差都解释为手速。

## 怎么读偏移与误差

- **正偏移**表示模型按更晚的时机估计。模型里 1.0 秒加上 +0.1 秒变为 1.1 秒。这里只改变对照预测，不会把已经标记的延迟改成 1.1 秒，也没有要求你实际出牌更晚。
- **相同样本比较**。在 −0.5 至 +0.5 秒的 11 个候选偏移上分别计算，越界值截到 0 或 4 秒。只要有一档缺少完整时序或需复核，整条排除并给出原因。若守牌生效前该波已结束，只要最终塔伤确定，仍可用于预测误差检验。操作容错筛选则要求守牌确实生效。
- **按局留出**。对第 g 局的任一行，先从拟合数据中移除第 g 局全部样本，重新选择使总绝对误差最小的偏移，再预测该局各行。误差按波次汇总，所以记录更多波次的局权重也更大。平局优先绝对值小的偏移，再优先较早的偏移。
- **偏差**以预测减实测计算。负值表示平均低估塔伤。RMSE 对少数很大的错误更敏感。没有预测无伤记录时，误判率显示「—」并导出 `null`。
- **适用范围**。不同版本、卡等、塔兵和采集规则请分别统计。卡片交互、落点、打点误差都可能表现为时间偏移。若用验证结果反复调规则，应另留一批未参与开发的录像做最终评估。

## English

**What is estimated?** A single global offset, chosen from −0.5 to +0.5 seconds in tenths, minimizes absolute tower-damage error. Positive means evaluating the model at a later effective delay. The raw measurement, rule engine and learned weights stay unchanged. This offset can reflect model error as well as annotation error.

**How to collect a row.** Choose a level-11 base-card interaction with one attacker, one defender and an initially full Princess Tower. Use a consistent patch and tower type. Under **录像复盘**, load a local recording made at normal speed. Slow playback is fine. Mark attack entry into tower range or arrival at the tower, then mark defense activation. Click **去校准**, check both cards, tower support and other conditions, and enter verified total tower damage. Use one anonymous ID for all pushes from the same match. Use distinct IDs for separate matches.

**How to interpret results.** The browser shows unshifted predictions, estimates fitted to the full sample, and leave-one-match-out estimates. Every row from the held-out match is removed before choosing its offset. At least two usable matches are required. Errors are pooled by observation. Bias is predicted minus observed damage. False-safe rate is the fraction of predicted zero-damage outcomes that actually leaked. It is undefined if the model never predicted zero damage.

Offsets are clipped to the supported 0–4 s grid. All offsets are compared on the same rows. A single partial or untimed outcome excludes that row. A known outcome before deployment remains usable for error measurement. Ties favor the smallest absolute offset, then the earlier offset. A smaller training error alone says little about new matches.

**Try the example.** Open **录像校准 → 查看合成示例** or run `node scripts/calibrate.js --demo`. The eight synthetic observations yield 158.5 HP baseline MAE, 39.625 HP fitted MAE and 79.25 HP held-out MAE. They are kept separate from personal annotations.

## 文件与命令 · Files and commands

```bash
node scripts/calibrate.js --demo
node scripts/calibrate.js defense-calibration.json > calibration-report.json
```

| 文件 · File | 内容 · Contents |
| --- | --- |
| `defense-calibration.json` | 校准原始数据。Importable annotations, including match IDs and seven settings |
| `calibration-report.json` | 分组计算结果、观测行 ID、11 个偏移量的误差。Derived report, not an import file |
| `replay-notes-*.json` | 独立复盘笔记，包含视频元数据和文字。Separate notes, not accepted as calibration input |

一条记录的格式如下。One illustrative record follows.

```json
{
  "format": "defense-calibration-v1",
  "records": [{
    "id": "row-01",
    "match": "M01",
    "attack": "Hog Rider",
    "defense": "Cannon",
    "options": {
      "delay": 1.0, "towers": 1, "pull": true, "gap": 3.5,
      "approach": null, "compact": true, "charged": false
    },
    "observed": 317
  }]
}
```

卡名使用[卡表](../coach/catalog.js)中的英文 ID。编号最多 48 个字符，英文字母或数字开头，后续可加点、下划线和连字符。JSON 上限 1 MiB，合并后最多 500 条。相同 ID 的相同记录会跳过，内容冲突时取消整次导入。不同 ID 不会按内容去重。只合并相同版本和条件的数据，提前统一局号，避免把不同局误合并。旧数据读取失败时不覆盖原存储。

Use English [catalog IDs](../coach/catalog.js). Record and match IDs have at most 48 ASCII characters. Start with a letter or digit, then use letters, digits, periods, underscores or hyphens. Files must be at most 1 MiB and the merged set must contain at most 500 rows. Identical IDs with identical content are skipped. Conflicting IDs reject the entire import. Different row IDs are never deduplicated by content. Matching match IDs are grouped together, so avoid collisions across devices. No video, filename or free-text notes are included in the calibration export.
