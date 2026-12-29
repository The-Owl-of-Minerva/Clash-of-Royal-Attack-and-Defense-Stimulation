# 皇室战争防守训练室

**[下载 DefenseCoach.html](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/raw/refs/heads/main/dist/DefenseCoach.html)**　·　[本地与服务器训练](docs/training.md)　·　[单防计算与数据说明](docs/duels.md)　·　[第一堂训练课](docs/practice.md)　·　[题库与资料索引](coach/lessons.js)

**0.5 版已内置两份训练好的选牌模型。** 打开离线页面，点「AI 选牌」，在单步强化学习和监督学习之间切换。用默认速猪卡组试一次飞桶，比较神经网络和规则计算各自选了哪张牌、花了多少费。可导入自己训练的 `policy.json`。

### 训练自己的模型

在项目根目录运行。CPU 使用 Python 和 NumPy，数据由 Node.js 生成。可在租用的 GPU 服务器上使用 PyTorch CUDA，也可直接使用离线页面，无需启动服务。

```bash
python -m pip install -r training/requirements.txt
python -m training.run --device cpu --algorithm bandit --out runs/local
```

[Windows、Linux、GPU、断点续训与实验说明](docs/training.md) · [三组配对实验结果](docs/benchmark.csv) · [训练代码](training/)

模型学习的是单次防守的规则回报。共 12,600 个合成情境，按进攻牌分组留出测试。三组划分中，单步模型平均花费较低，监督模型平均塔伤较少。测试未使用真实玩家对局，未训练整场连贯出牌。

### 0.1 秒时机训练

从 124 张基础卡中选攻守各一张，比较 0.0 到 4.0 秒的 41 档塔伤，查看无伤区间，或通过录像打点带入自己的延迟。支持自选八卡、全卡比较和 CSV 导出。

先试「单猪」，点「下一处变化」。默认模型里，加农炮在 1.0 秒生效时能打出第四发，延迟到 1.1 秒就少打一发，预计塔伤从 0 变成 317。两次都赚 1 费。打开逐次命中记录，看看最后一发与炮被拆掉的时间差。[查看训练步骤与示例](docs/duels.md)

**0.1 秒是调节步长。** 11 级条件估算尚未经过实战校准。默认 15,376 组含 8,201 组局部估计、1,098 组普通建筑进攻和 492 组需指定前置牌的情况，详细口径见[覆盖表](docs/duels.md#读懂结果)。

如果你看到右桥一只野猪，手里有炮和冰精灵，你会两张同时下吗？先想想对方的地震回手了没有。多交 1 费有时能保住一座塔，有时只是把原本能赚的那 1 费花掉了。

这是一套供玩家在对局之间使用的离线练习。首版课程选用**经典 2.6 速猪**，用真实卡牌和规则设计情境，练习判断进攻、选择第一张防守牌、看清下一步信号，以及复盘实际操作对塔血和圣水的影响。

## 开始练习

下载上面的单文件，用浏览器打开。若链接显示源代码，进入 [GitHub 文件页](dist/DefenseCoach.html) 点击 **Download raw file**。也可以下载并解压项目，打开根目录的 `index.html`。训练过程不需要账号、API key 或服务器。查看外部参考资料时需要网络。

| 模式 | 怎么练 | 怎么判断有进步 |
| --- | --- | --- |
| 单防计算 | 选择攻守牌，以同一条件比较自选八卡或全部 124 张 | 先判断能否无伤，再看费差。每次调 0.1 秒，对照锁塔、最后一发和主攻命中次数 |
| AI 选牌 | 在单防计算页切换内置模型或导入自训参数 | 查看模型首选与规则对照，核对无伤时能否进一步省费 |
| 实战判断 | 20 道题，每题给出当时已知条件、四张手牌和当前圣水。选择后比较三种解法 | 记录首次答对数和最近答错的题。开启「先口述」，说出下牌位置、时机和补牌条件 |
| 记牌盲练 | 选速猪或飞桶作为对手，盯一张关键牌。逐张点击或选择 1.6 秒、0.9 秒节奏 | 看到 8–13 张合法出牌后，报出目标还差几张回手。复查最近一次出现位置以及实际过牌费用 |
| 录像复盘 | 打开自己的对局录屏，定格、写下判断，再看结局。没有视频也可手动填 | 分别记是否化解、主攻伤害、法术伤害、亡语等其他塔伤和双方出费。可在录像打点测时并带回单防页，复盘笔记可导出 JSON |

### 课程目录

| 题号 | 对局主题 | 特别留意 |
| --- | --- | --- |
| 01–04 | 单猪、猪震与贴边猪 | 常规炮位，挤猪失败怎么补救，震波与骷髅兵的时机 |
| 05–08 | 飞桶与骗滚木 | 后桶判读，何时可以把滚木交给别的目标，等级门槛 |
| 09–12 | 单球、外绕球、樵夫球、矿球 | 第一枪目标，防空站位，临死炸弹，矿工落点 |
| 13–16 | 普通与进化皇家巨人、皮卡槌、石头人 | 炮能活多久，谁负责拖时间，何时停下过牌留火球 |
| 17–20 | 四卡轮转与残局 | 回手和有费是两件事，法术斩杀线，冰精灵能否挨一枪 |

**训练题是根据资料编写的教学情境。** 同等级普通卡、普通公主塔是默认前提，特殊情况会另行写明。题目会给出这一组条件下的推荐，点击后可看替代解法的代价、操作要点、练习方法和出处。教学录像的链接指向对应对局章节，题目并非逐帧摘录。

## 如何看结果

一波的费差等于对方实际出费减去我方实际出费。回费、漏费和反打残兵会影响后续局面，仅凭局部费差无法得出双方实时余额。

- **无伤赚费**需要确认威胁已化解、我方总塔伤为 0、费用差大于 0。
- **主攻零命中**可用于分析操作。野猪零锤却吃到地震、气球没有投弹但亡语炸到塔，都达不到严格的无伤标准。
- 缺少记录时，未知项不会被当作 0。已经知道受到伤害、平费或亏费时，仍可明确判为未达标。
- 题目正确率、记牌表现和真实对局结果分别记录。答题正确率不能直接当作天梯胜率。

## 资料与适用范围

- [经典八卡与费用](https://clash.world/deck-building/hog-2-6-cycle-deck-guide-best-evo-and-hero-picks/) 和 [RoyaleAPI 四卡循环](https://royaleapi.com/blog/four-card-cycle) 用来核对卡组和轮转。当前记牌练习只覆盖没有镜像、特殊抽牌或技能干预的普通八卡序列。
- [2.6 Hog Guide](https://github.com/thaibm/2.6-hog-guide/blob/main/hog-2.6-guide.md#cannon-placements)、[实战对局笔记](https://github.com/thaibm/2.6-hog-guide/blob/main/hog-2.6-matchups.md)、[6Dad 飞桶观察方法](https://ddocs.royaleapi.com/strategy/goblin-barrel-defense.html) 和 [Ian77 对局教学](https://www.youtube.com/watch?v=3CfB2vCnPOo) 提供练习思路。部分站位资料较早，建议在当前版本用友谊战校准。
- 数值题注明卡等，采用 [crtool](https://crtool.app/en/units/earthquake/) 2026 年 12 月 3 日的基础卡数据快照。每题下有对应等级表。版本变化可对照 [Supercell 平衡公告](https://supercell.com/en/games/clashroyale/blog/release-notes/december-2026-balance-changes/)。进化炮、英雄火枪手、特殊塔兵等交互不能直接套用普通卡结论。

## 批量分析

```bash
node scripts/matrix.js --attack 野猪骑士 --defense 加农炮 --delay 1.1
node scripts/matrix.js --attack 野猪骑士 --defense 加农炮 --sweep --out timing.csv
node scripts/matrix.js --out single-defense.csv
```

[基础卡参数](coach/catalog.js) · [单防计算](coach/duel.js) · [批量导出](scripts/matrix.js) · [版本、误差与研究建议](docs/duels.md)

## 隐私和开发

录像只通过浏览器本地文件接口播放。自选八卡、作答和笔记在浏览器允许时存到本机，记牌计分只在当前会话有效。JSON 导出会包含笔记及关联录像的文件名、大小、修改时间和决策点，不含视频。重开页面要重新选择原录像。移动单文件、清理数据或更换浏览器可能丢失记录，重要笔记请提前导出。

本项目不连接游戏客户端，不采集实时画面，不依赖外部 AI 服务。判断题的反馈来自题库，录像内容与费用由玩家自行核对。此前的虚构规则实验保留在 [archive/v0.1](archive/v0.1/)，与本版课程分开。

开发建议使用 Node.js 20 或更新版本。修改 `coach/` 后，在项目根目录执行以下命令以更新单文件并验证它和源码一致。

```bash
node scripts/bundle.js
node --test
python -m unittest discover -s training -p "test_*.py" -v
```

非官方玩家学习项目，与 Supercell 无隶属或赞助关系。Clash Royale 及相关名称归其权利人所有。
