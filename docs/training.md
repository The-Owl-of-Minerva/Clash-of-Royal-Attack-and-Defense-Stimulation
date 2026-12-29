# 在本地或租用的服务器训练单防模型 · v0.8

本页讲单波选牌。单波模型导出为 `policy.json`，从「单防计算 → AI 选牌」导入。四波 Double DQN 共享塔血、圣水和牌序，导出为 `sequence-policy.json`，从「连续防守」导入。四波训练、自选卡组、服务器后台运行和独立 Python 包的用法见[服务器手册](server.md)。

给定一张进攻牌、四张手牌、塔火、建筑能否拉扯和生效延迟，模型给每种防守动作打分。第五个动作是「不出牌」。最终目的是学会看出什么时候能省下圣水，什么时候多花一费能保住塔血。

模型的反馈来自 [单防计算器](duels.md)。这项实验只能检验网络在既定规则下的选牌表现。未使用天梯数据、录像自动标注或玩家胜率，也未训练完整对局策略。

## 直接体验

下载 [DefenseCoach.html](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/raw/refs/heads/main/dist/DefenseCoach.html)，用浏览器打开，点「AI 选牌」。内置两份实际训练过的权重，均可导出。页面无需 Python、API 密钥、服务器进程或联网推理。

先用默认经典速猪卡组试「飞桶」，保留单塔和默认条件，将生效延迟设为 0.0 秒。内置单步模型会选火球，监督模型会选滚木。两种应对在这里都算零塔伤，但火球多花两费。这是一次可复现的模型失误。切换方案并检查逐次命中记录，再用自己的录像核对。

- 左侧是神经网络预测分数最高的动作，右侧是对同一批候选逐项计算实际规则回报后的最佳动作。两侧的塔伤都由规则算出。预测分数可能小于 0 或大于 1，不代表概率。
- 模型输入不包含结算标签。网页先用规则判定哪些候选在计算范围内，再用静态特征打分。这种筛选依赖规则模型，不能据此声称神经网络已经取代规则计算。
- 可选八卡或全卡。训练和评估时只比较 4 张随机候选牌与不出牌，扩大候选池属于外推。进攻牌来自训练、验证还是留出测试组会单独标记。
- 适用条件为基础形态、初始接敌距离 3.5 格、自动估计到塔时间、单位聚拢、未预先冲锋。支持改变塔数、拉扯和 0.0 至 4.0 秒的生效延迟。超出适用范围时仍可用原来的单防计算。
- 不采用需复核、无主动进攻、上下文不全或本波结束前未生效的候选。124 张卡仍可用于原单防工具，学习任务只覆盖能得到相应反馈的子集。本版共覆盖 63 种进攻牌，每个划分用其中 45 种训练。

## 本地 CPU

建议先用 CPU。小模型的规则数据生成也在 CPU 上完成，租高端显卡通常无法缩短这一部分。以下命令从仓库根目录执行。建议 Python 3.11 或 3.12。CPU 训练只需 NumPy。下载并解压 [Python 独立包](../dist/DefenseTraining.zip) 后，在包含 `training/` 的目录中执行即可。生成数据、训练、续训和复评都不依赖 Node.js。

如果还要开发网页，可以下载并解压 [源码 ZIP](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/archive/refs/heads/main.zip)，或者运行下面的命令。

```bash
git clone https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation.git
cd Clash-of-Royal-Attack-and-Defense-Stimulation
```

### Windows PowerShell

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r training/requirements.txt
.\.venv\Scripts\python.exe -m training.run --device cpu --algorithm bandit --contexts 6000 --epochs 40 --out runs/local
```

### Linux 或 macOS

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r training/requirements.txt
python -m training.run --device cpu --algorithm bandit --contexts 6000 --epochs 40 --out runs/local
```

训练完成后打开单文件页面，选择「AI 选牌实验 → 导入模型」，载入 `runs/local/policy.json`。不用复制 Python 或安装浏览器插件。导入只在当前页面生效。导入参数用于矩阵计算，文件内的评估指标是自报结果。如需验证，请用原始数据复评。

以下命令默认使用有 NumPy 的 Python。Windows 若未激活虚拟环境，请把 `python` 换成 `.\.venv\Scripts\python.exe`。

## 加大训练量

| 单模型配置 | 情境总数 | 每轮基础训练 | 每轮额外复练 | 轮次 | 隐藏层 | 批大小 | 初始学习率 |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| `standard` | 6,000 | 取决于划分 | 0 | 40 | 64 / 32 | 128 | 0.002 |
| `intensive` | 63,000 | 45,000 | 11,250 | 150 | 96 / 64 / 32 | 256 | 0.0015 |
| `marathon` | 252,000 | 180,000 | 45,000 | 300 | 128 / 96 / 64 | 512 | 0.001 |

**本次网页内置的是增强档。** 最大档提供给有充足机器时间的用户，本次未执行完整训练。单独运行一次 `training.run` 只训练一个模型。显式传入参数可以覆盖配置。传入 `--data` 时，以文件中的情境数为准。增强档数据文件约 159 MiB，训练还会把特征和标签读入内存。

下面两步可重建网页使用的两份候选模型。第一步用已知费用单独计分，第二步直接估计净回报，共用同一份数据。数据和划分种子都是 2026。

```bash
python -m training.run --device cpu --profile intensive --algorithm bandit --head damage --out runs/strong
python -m training.run --device cpu --profile intensive --algorithm supervised --head reward --data runs/strong/data.jsonl --out runs/strong-full
```

若想试最大档，在一个新目录运行。要先验证流程可以加 `--contexts 630 --epochs 2`，但之后要用不同目录跑完整规模。

```bash
python -m training.run --profile marathon --device auto --algorithm bandit --head damage --out runs/long
```

- **难例复练**。先随机打乱训练组，再按每批更新前的绝对误差从大到小排序。单步模型只比较已选动作的误差，监督模型取一手中五个动作的最大误差。默认增强档按累计比例选出 25% 的手牌，攒满一批就加练，末批不足时直接更新。每轮共 176 次基础更新和 44 次复练更新。复练保留已选动作与反馈，不重新选牌，不读取验证题或测试题。
- **学习率**。两种增强配置使用余弦衰减，在第 150 或 300 轮降至初始值的 10%，以后保持不变。可设 `--schedule constant` 停用，或在新任务开始时指定 `--decay-epochs`。衰减周期独立于目标轮数，方便断点续训。传 `--replay 0` 可以关闭复练。
- **训练记录**。`observations` 只统计基础训练看到的动作数。`replayedLabels` 单列重复使用次数。`mse` 和 `replayMse` 分开报告。`updates` 是累计 Adam 更新次数。训练 150 轮的单步模型使用 6,750,000 次基础反馈和 1,687,500 次复练反馈，监督模型各为五倍。相同情境会反复出现。

## 租用服务器或现成 GPU

可直接使用上面的 CPU 步骤，也可使用预装 PyTorch 和 NVIDIA 驱动的 Linux 实例。上传独立包或 `training/` 文件夹即可。若已在本机生成数据，也可单独上传后复用。仅训练和下载参数，无需开放 Web 端口。

**在服务器或本机准备一份共用数据。** 已运行本地训练时也可以直接复用 `runs/local/data.jsonl`。

```bash
python -m training.build_data --contexts 63000 --seed 2026 --out runs/shared.jsonl
```

在服务器的项目根目录放好同一份 `runs/shared.jsonl`。若供货商提供的环境已有 GPU 版 PyTorch，请用该环境的 Python。否则先按 [PyTorch 安装选择器](https://pytorch.org/get-started/locally/)选择匹配的平台和 CUDA 构建。生成数据、训练和复评均无需 Node.js。

```bash
python -m pip install -r training/requirements.txt
python -c "import torch; print(torch.__version__, torch.cuda.is_available()); print(torch.cuda.get_device_name(0))"
python -m training.run --device cuda --data runs/shared.jsonl --algorithm supervised --profile intensive --head reward --out runs/gpu
```

在服务器持久盘保存 `runs/`，训练结束下载 `runs/gpu/policy.json` 即可用于网页。如果要续训，保留整个输出目录和原始数据。`--device cuda` 在 CUDA 不可用时会报错，`--device auto` 优先选用可用 CUDA，否则走 NumPy。CUDA 路径使用 PyTorch 张量，CPU 与 CUDA 共用前向传播、手写反向传播、Adam 更新和参数布局。发布时实际跑过 CPU，CUDA 真机互通测试因环境无 GPU 而跳过。小批量涉及主机和显卡间传输，未承诺加速。

## 断点、复评与换算法

每轮结束保存检查点。新任务要求输出目录为空，避免覆盖旧实验。异常中断发生在首轮之前时可以复用已生成的数据，改用新目录。续训时的轮数是目标总轮次，不能修改原学习率、批大小、种子、算法、网络形状或数据。续训时省略 `--profile`，程序会继承原配置，包括输出方式、复练比例和学习率计划。恢复时可更换设备，硬件变化可能造成浮点差异。

```bash
python -m training.run --device cpu --out runs/local --resume --epochs 80
python -m training.run --out runs/local --evaluate
python -m training.run --device cpu --data runs/local/data.jsonl --algorithm supervised --epochs 40 --out runs/full-feedback
```

复评使用导出的最佳轮次模型和留出组，在 CPU 上计算。复评或续训时如果数据文件搬家，用 `--data` 指向新位置。数据摘要不一致会拒绝使用。

开发网页时，可以在完整仓库中另用 `node scripts/verify-policy.js runs/local/policy.json runs/local/data.jsonl` 做交叉检验。该脚本用浏览器端特征和推理代码重新计算留出组零塔伤率、平均塔伤、平均费用、无伤赚费率及平均回报，并逐项核对导出报告。独立训练包无需执行此步骤。

| 文件 | 用途 |
| --- | --- |
| `data.jsonl` | 自动生成的离线样本。显式使用 `--data` 时不重复拷贝 |
| `source.json` | 记录本机数据路径，供复评定位 |
| `last.npz` | 最近完成轮次的权重、Adam 状态、最佳轮次、历史和配置。使用纯数值数组及 JSON 元数据 |
| `history.json` | 每轮训练损失、已观察动作数、探索率和验证集回报 |
| `metrics.json` | 留出组结果，含四种对照 |
| `policy.json` | 验证集选出的最佳模型，包含层参数、特征名、分组和指标，可导入网页 |

默认 `--hidden 64 32`、`--lr 0.002`、`--batch 128`、`--seed 2026`。批大小按情境数计算，隐藏层可设 1 到 3 层，每层 1 至 256 个神经元。页面接收最多 5 MiB 的 JSON，不会执行上传的 Python 或 JS。运行目录已加入 Git 忽略清单。

## 实验设计

每个情境固定一张进攻牌，随机抽取 4 张互不重复的适用防守牌，外加不出牌。生成器轮换进攻牌。可用塔数按无塔、单塔、双塔权重 1、6、1 采样，拉扯开关以 75% 概率打开。延迟从攻方仍然存活的 0.1 秒档位里抽样，最长 4 秒。同一进攻牌的不同延迟和手牌全部划到同一组。分组按**进攻角色**，一张留出的进攻牌仍可能作为防守牌出现在训练集。

输入为 60 个静态特征，包含双方费用、血量、目标类型、接敌时间、塔火和粗略伤害预算。Python 训练用 [features.py](../training/features.py)，网页推理用 [features.js](../coach/features.js)。增强档的网络为 60 → 96 → 64 → 32 → 1，三层 ReLU，线性输出一个标量。

[Python 生成器](../training/build_data.py)按种子生成固定顺序的情境。v0.8 已用种子 2026 核对全部 63,000 条数据，Python 和原有 JavaScript 生成的 JSONL 逐字节一致。扩大到 63,000 条时，首行的情境总数会改变，前 12,600 条样本保持不变。旧版 JavaScript 生成器保留在 [scripts/reference-data.js](../scripts/reference-data.js)，只用于前端交叉检验。

设这一波估算塔伤为 D，防守花费为 C。零伤回报为 `1 − 0.03 × C`，有伤时为 `−√(D / 3052) − 0.03 × C`。所以同一手牌内优先无伤，再省费。无伤无法实现时，少掉血和少花费之间存在权衡。圣水返还、未来轮转和残兵价值不在这里计分。

| 模式 | 每个情境每轮使用的训练反馈 | 优化方式 |
| --- | --- | --- |
| `bandit` | 只观察本次选中动作的回报 | 神经网络上下文老虎机，ε-greedy 选牌，探索概率按 `max(0.12, 0.85 × 0.91^(epoch−1))` 下降，用已选回报回归 |
| `supervised` | 同时观察 5 个候选动作的回报 | 全反馈监督回归，同样用均方误差与 Adam |

每次出牌后该情境结束，没有下一回合的价值自举。单步学习用的是预计算的规则反馈，每一轮仍可能探索同一情境的其他动作。验证和测试可以比较所有候选。相同训练轮数下，监督方法每轮能看到 5 倍的动作反馈，不能将两者当作等标签预算实验。

### 两种预测目标

- `--head reward` 直接拟合上述回报。v0.6 的 `defense-policy-v1` 文件仍能使用。
- `--head damage` 拟合回报中的塔伤项，即无伤时为 1，有伤时为 `−√(D / 3052)`。选牌时把预测值限制在 [−1, 1]，再用动作本身的费用扣去 `0.03 × C`。只使用出牌前就知道的费用。此类模型使用 `defense-policy-v2`，请用新版页面导入。两种模型都以原始净回报做验证和测试。

## 可复现对照

在项目根目录执行。第一条命令重建本次增强档，第二条复现 v0.6 的 12,600 题、50 轮基线。单模型标准配置与旧版基准的规模不同。每条命令都在独立目录内生成数据，种子固定为 2026。缺少内存时把 `--jobs 2` 改为 `--jobs 1`，GPU 仅使用一个任务。

```bash
python -m training.benchmark --profile intensive --device cpu --jobs 2 --out runs/benchmark
python -m training.benchmark --profile standard --device cpu --jobs 2 --out runs/old
```

增强档每个划分使用 45 种进攻牌训练、9 种验证、9 种测试，分别对应 45,000、9,000、9,000 个情境。对 2026、2027、2028 三个划分分别运行两种学习方法，每种尝试两个输出方式，共 12 次。每次都训练 150 轮。每种方法先按验证回报选出最佳轮次，再按同一标准选输出方式，平局优先直接预测回报。测试集只用于报告。网页沿用预先指定的 2026 划分。

- [selection.csv](selection.csv) 给出每个候选的训练量、最佳轮次、验证回报和是否入选。训练目录里的 `reward/bandit-2026/` 和 `damage/bandit-2026/` 各自保留可续训断点。最终选出的便携模型另存到 `bandit-2026/policy.json`，可直接导入网页。监督方法目录同理。
- [benchmark.csv](benchmark.csv) 逐组列出六种策略的留出结果。包括不出牌、随机、最低费和知道所有候选结果的规则对照。无伤赚费率只统计不出牌会受伤的情境，要求实际出了牌、无伤、出费低于对手。
- 单步模型的 2026 验证回报从第 4 轮的 0.24090 降到第 150 轮的 0.19625。同期基础训练均方误差从 0.05771 降到 0.00351。训练拟合仍在改善，但对未参与训练的进攻牌已经出现过拟合。因此内置单步模型使用第 4 轮，监督模型使用第 3 轮。

### 三个划分的平均表现

下表是[逐组结果](benchmark.csv)的算术平均。不同划分可能包含相同的留出牌种，不能将其视为三次独立实战。

| 选牌方法 | 平均塔伤 | 平均花费 | 零塔伤率 | 无伤赚费率 | 平均回报 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 单步强化学习 | 346.32 | 3.23 | 54.97% | 17.24% | 0.2548 |
| 监督学习 | 337.12 | 3.57 | 55.00% | 14.99% | 0.2482 |
| 五个动作等概率随机 | 749.47 | 3.08 | 32.58% | 6.77% | −0.1285 |
| 只选手中最便宜的牌 | 789.25 | 2.24 | 29.73% | 13.73% | −0.1484 |
| 不出牌 | 1297.68 | 0.00 | 8.01% | 0.00% | −0.4964 |
| 已知全部规则回报后的最佳选择 | 294.99 | 2.84 | 55.68% | 24.17% | 0.2892 |

零塔伤率的分母是各组全部 9,000 个测试情境。无伤赚费率的分母依次为 7,838、7,999 和 9,000。随机对照取五个动作的精确均值。规则对照给出当前候选与回报定义下的上限，不能解释为现实最优策略。

### 比较新旧模型

新旧策略必须面对同一批题。下面的命令会核对两份数据的逐行前缀、模型及分组，再将每组 1,800 道原题和 7,200 道新增题分开比较。其他两组将路径中的 2026 换成 2027 或 2028，并使用新的输出文件名。差值均按新版减旧版计算。

```bash
python -m training.transfer --old-data runs/old/benchmark.jsonl --data runs/benchmark/benchmark.jsonl --old-bandit runs/old/bandit-2026/policy.json --old-supervised runs/old/supervised-2026/policy.json --bandit runs/benchmark/bandit-2026/policy.json --supervised runs/benchmark/supervised-2026/policy.json --out runs/transfer-2026.json
```

对应报告见 [2026](transfer.json)、[2027](transfer-2027.json) 与 [2028](transfer-2028.json)。各组新增题与原题沿用相同的留出进攻牌，不能当成独立的进攻牌样本。各组均值与使用建议见 [README](../README.md#results)。

### 比较同版本两种策略

使用上述基准实验的两份模型，或从网页分别导出两份内置模型，配合数据种子 2026、63,000 个情境的 JSONL 复评。程序会核对数据摘要、进攻牌划分、特征顺序及重算后的指标。输出文件须是新路径。

```bash
python -m training.paired --data runs/benchmark/benchmark.jsonl --left runs/benchmark/bandit-2026/policy.json --right runs/benchmark/supervised-2026/policy.json --draws 5000 --seed 2026 --out runs/paired.json
```

[配对报告](paired.json)按左侧模型减右侧模型计算。每次从 9 种测试进攻牌中有放回抽 9 次，保留同一进攻牌的所有手牌、塔火和时机。两种策略共享抽样次数。每个指标按有效行数加权，无伤赚费率忽略分母为零的抽样。报告以配对差的 2.5% 和 97.5% 分位数为区间端点。有效进攻牌不足两种时不报告区间。

在 2026 划分上，内置单步模型相对监督模型每次平均少花 0.266 费，多掉 11.76 点塔血。无伤赚费率高 3.20 个百分点，配对 95% 区间为 [+0.47, +6.55] 个百分点。回报差区间包含 0。这里只反映固定权重和留出进攻牌的波动，未覆盖重新训练的不确定性，也没有做多重比较校正。验证实战塔伤请使用[按局留出校准](calibration.md)。

### 四波加练与打包

运行下列命令重建四波加练模型。与标准模型使用同样的八卡、牌组划分和测试序列。三个种子各 491,520 组练习，每组最多四次决策。三组平均保塔率从 49.09% 变为 48.61%，所以保留原模型作为对照。两份模型在网页上都按玩家出牌前的同一局面给出建议。自训卡组不显示这项并列比较。详见[服务器说明](server.md)。

```bash
python -m training.sequence_benchmark --device cpu --profile intensive --out runs/four-wave
```

如需在完整仓库更新加练模型，执行 `node scripts/embed-series.js runs/four-wave/series-2026/sequence-policy.json --intensive`，再重建网页。省略 `--intensive` 会替换标准模型。两份模型的规则表、卡组顺序、折扣和进攻牌划分须一致才能对照。

### 重新打包和测试

仅限完整仓库，前端开发需 Node.js 20+。只在想替换仓库内置示例时运行前两行。日常练习用「导入模型」即可。

```bash
node scripts/embed-models.js runs/benchmark/bandit-2026/policy.json runs/benchmark/supervised-2026/policy.json
node scripts/bundle.js
node --test
python -m unittest discover -s training -p "test_*.py" -v
```

模型反馈和验证数据都来自同一套手写规则。要研究人类训练效果，可以把新录像作为独立外部评估集，保留版本、卡等、塔兵、摆位和实际生效时间，先测误判无伤的比例。当前程序不会自动用玩家录像再训练。
