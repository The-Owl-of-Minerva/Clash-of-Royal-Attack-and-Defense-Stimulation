# 在本地或租用的服务器训练单防模型 · 0.7

本页讲单步选牌。要训练四波 Double DQN、在服务器后台运行、换卡组或使用独立 Python 包，请看[服务器手册](server.md)。两类模型的输入和导入位置不同。

给定一张进攻牌、四张手牌、塔火、建筑能否拉扯和生效延迟，模型给每种防守动作打分。第五个动作是「不出牌」。最终目的是学会看出什么时候能省下圣水，什么时候多花一费能保住塔血。

模型的反馈来自 [单防计算器](duels.md)。这项实验只能检验网络在既定规则下的选牌表现。未使用天梯数据、录像自动标注或玩家胜率，也未训练完整对局策略。

## 直接体验

下载 [DefenseCoach.html](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/raw/refs/heads/main/dist/DefenseCoach.html)，用浏览器打开，点「AI 选牌」。内置两份实际训练过的权重，均可导出。页面无需 Python、API 密钥、服务器进程或联网推理。

先用默认经典速猪卡组试「飞桶」，生效延迟设为 0.0 秒。内置单步模型会选火球，监督模型会选滚木。两种应对在这里都算零塔伤，但火球多花两费。这是一次可复现的模型失误。切换方案并检查逐次命中记录，再用自己的录像核对。

- 左侧是神经网络预测分数最高的动作，右侧是对同一批候选逐项计算实际规则回报后的最佳动作。两侧的塔伤都由规则算出。预测分数可能小于 0 或大于 1，不代表概率。
- 模型输入不包含结算标签。网页先用规则判定哪些候选在计算范围内，再用静态特征打分。这种筛选依赖规则模型，不能据此声称神经网络已经取代规则计算。
- 可选八卡或全卡。训练和评估时只比较 4 张随机候选牌与不出牌，扩大候选池属于外推。进攻牌来自训练、验证还是留出测试组会单独标记。
- 适用条件为基础形态、初始接敌距离 3.5 格、自动估计到塔时间、单位聚拢、未预先冲锋。支持改变塔数、拉扯和 0.0 至 4.0 秒的生效延迟。超出适用范围时仍可用原来的单防计算。
- 不采用需复核、无主动进攻、上下文不全或本波结束前未生效的候选。124 张卡仍可用于原单防工具，学习任务只覆盖能得到相应反馈的子集。默认训练集含 63 种进攻牌。

## 本地 CPU

建议先用 CPU。小模型的规则数据生成也在 CPU 上完成，租高端显卡通常无法缩短这一部分。以下命令从仓库根目录执行。建议 Python 3.11 或 3.12。CPU 训练只需 NumPy。所有训练与数据生成命令均可在 [Python 独立包](../dist/DefenseTraining.zip) 内执行。

获取项目可以下载并解压 [源码 ZIP](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/archive/refs/heads/main.zip)，或者运行下面的命令。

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

## 租用服务器或现成 GPU

可直接使用上面的 CPU 步骤，也可使用预装 PyTorch 和 NVIDIA 驱动的 Linux 实例。上传独立包或 `training/` 文件夹即可。若已在本机生成数据，也可单独上传后复用。仅训练和下载参数，无需开放 Web 端口。

**在服务器或本机准备一份共用数据。** 已运行本地训练时也可以直接复用 `runs/local/data.jsonl`。

```bash
python -m training.build_data --contexts 12600 --seed 2026 --out runs/shared.jsonl
```

在服务器的项目根目录放好同一份 `runs/shared.jsonl`。若供货商提供的环境已有 GPU 版 PyTorch，请用该环境的 Python。否则先按 [PyTorch 安装选择器](https://pytorch.org/get-started/locally/)选择匹配的平台和 CUDA 构建。生成数据、训练和复评均无需 Node.js。

```bash
python -m pip install -r training/requirements.txt
python -c "import torch; print(torch.__version__, torch.cuda.is_available()); print(torch.cuda.get_device_name(0))"
python -m training.run --device cuda --data runs/shared.jsonl --algorithm supervised --batch 256 --epochs 80 --out runs/gpu
```

在服务器持久盘保存 `runs/`，训练结束下载 `runs/gpu/policy.json` 即可用于网页。如果要续训，保留整个输出目录和原始数据。`--device cuda` 在 CUDA 不可用时会报错，`--device auto` 优先选用可用 CUDA，否则走 NumPy。CUDA 路径使用 PyTorch 张量，CPU 与 CUDA 共用前向传播、手写反向传播、Adam 更新和参数布局。发布时实际跑过 CPU，CUDA 真机互通测试因环境无 GPU 而跳过。小批量涉及主机和显卡间传输，未承诺加速。

## 断点、复评与换算法

每轮结束保存检查点。新任务要求输出目录为空，避免覆盖旧实验。异常中断发生在首轮之前时可以复用已生成的数据，改用新目录。续训时的轮数是目标总轮次，不能修改原学习率、批大小、种子、算法、网络形状或数据。恢复时可更换设备，硬件变化可能造成浮点差异。

```bash
python -m training.run --device cpu --out runs/local --resume --epochs 80
python -m training.run --out runs/local --evaluate
python -m training.run --device cpu --data runs/local/data.jsonl --algorithm supervised --epochs 40 --out runs/full-feedback
```

复评使用导出的最佳轮次模型和留出组，在 CPU 上计算。复评或续训时如果数据文件搬家，用 `--data` 指向新位置。数据摘要不一致会拒绝使用。在完整仓库开发网页时，可以另用 `node scripts/verify-policy.js runs/local/policy.json runs/local/data.jsonl` 核对 JavaScript 推理。该步骤只用于前端开发。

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

输入为 60 个静态特征，包含双方费用、血量、目标类型、接敌时间、塔火和粗略伤害预算。Python 训练用 [features.py](../training/features.py)，网页推理用 [features.js](../coach/features.js)。v0.7 的 Python 生成器以种子 2026 生成 12,600 条数据，与旧版 JSONL 逐字节一致。旧版 JavaScript 生成器移至 [scripts/reference-data.js](../scripts/reference-data.js)，只用于前端交叉检验。本次算例的网络为 60 → 64 → 32 → 1，两层 ReLU，线性输出一个动作价值。每种模型都对输入动作产生一个标量。

设这一波估算塔伤为 D，防守花费为 C。零伤回报为 `1 − 0.03 × C`，有伤时为 `−√(D / 3052) − 0.03 × C`。所以同一手牌内优先无伤，再省费。无伤无法实现时，少掉血和少花费之间存在权衡。圣水返还、未来轮转和残兵价值不在这里计分。

| 模式 | 每个情境每轮使用的训练反馈 | 优化方式 |
| --- | --- | --- |
| `bandit` | 只观察本次选中动作的回报 | 神经网络上下文老虎机，ε-greedy 选牌，探索概率按 `max(0.12, 0.85 × 0.91^(epoch−1))` 下降，用已选回报回归 |
| `supervised` | 同时观察 5 个候选动作的回报 | 全反馈监督回归，同样用均方误差与 Adam |

每次出牌后该情境结束，没有下一回合的价值自举。单步学习用的是预计算的规则反馈，每一轮仍可能探索同一情境的其他动作。验证和测试可以比较所有候选。相同训练轮数下，监督方法每轮能看到 5 倍的动作反馈，不能将两者当作等标签预算实验。

## 可复现对照

```bash
python -m training.benchmark --device cpu --out runs/benchmark
```

固定数据种子 2026，生成 12,600 个情境。对每组种子 2026、2027、2028 都用相同的进攻牌划分配对跑两种算法。每组按 45 / 9 / 9 种进攻牌分成 9,000 个训练、1,800 个验证和 1,800 个测试情境。每次跑 50 轮，按验证集平均回报选轮次，之后用导出的参数在测试集复评。页面内置的是事先指定的首组种子 2026，两份模型都采用第 25 轮。测试结果也保存在 [benchmark.csv](benchmark.csv)。

下表是三个划分各自指标的算术平均。不同划分可能含有相同进攻牌，数值用于探索性比较，不是三次独立天梯试验。

| 选牌方法 | 平均塔伤 | 平均花费 | 零塔伤率 | 无伤赚费率 | 平均回报 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 神经网络单步强化学习 | 373.43 | 3.05 | 54.91% | 17.37% | 0.2513 |
| 神经网络监督学习 | 356.80 | 3.31 | 54.96% | 16.67% | 0.2493 |
| 五个动作等概率随机 | 740.79 | 3.07 | 32.59% | 7.10% | −0.1264 |
| 只选手中最便宜的牌 | 781.23 | 2.24 | 30.44% | 13.89% | −0.1375 |
| 不出牌 | 1286.13 | 0.00 | 7.94% | 0.00% | −0.4950 |
| 已知全部规则回报后的最佳选择 | 292.40 | 2.81 | 55.63% | 24.59% | 0.2897 |

零塔伤率分母为全部测试情境。无伤赚费率仅在不出牌会掉血的情境上统计，要求出了牌、塔伤为零且守牌更便宜。三组分母分别为 1,569、1,602、1,800。随机对照用五个动作的精确均值。最佳选择是当前候选与回报定义下的上限，不能解释为现实最优策略。两种网络的实际差异小于不同留出牌组造成的波动。

### 两个固定策略的配对区间

完成上面的基准实验后，可在同一组测试手牌上比较两份权重。也可把网页的两份内置权重分别导出，配合数据种子 2026、12,600 情境的 JSONL，替换下面的三个输入路径。程序会核对数据摘要、进攻牌划分、特征顺序及重算后的指标。输出文件须是新路径。

~~~bash
python -m training.paired --data runs/benchmark/benchmark.jsonl --left runs/benchmark/bandit-2026/policy.json --right runs/benchmark/supervised-2026/policy.json --draws 5000 --seed 2026 --out runs/paired.json
~~~

[示例报告](paired.json)的方向为左减右。每次从 9 种测试进攻牌中有放回抽 9 次，保留同一进攻牌的所有手牌、塔火和时机。同一组抽样次数应用于左右两份权重。每个指标以有效行数加权，无伤赚费率剔除不出牌也无伤的情境。若某次抽样该指标分母为 0，就只剔除该指标本次结果。有效进攻牌不足两种时，不给区间。报告给出差值分布的 2.5% 和 97.5% 分位点。

种子 2026 下单步模型相对监督模型的无伤赚费率差为 +1.72 个百分点，区间为 [+0.11, +4.32]，平均塔伤差为 +13.28，区间为 [−2.57, +31.51]。九个组的结果对留出牌种敏感。这些探索性区间既未覆盖重新训练的不确定性，也没有对五项指标做多重比较校正。验证真实塔伤时，请使用单独的[按局留出校准](calibration.md)。

### 重新打包和测试

仅限完整仓库，前端开发需 Node.js 20+。只在想替换仓库内置示例时运行前两行。日常练习用「导入模型」即可。

```bash
node scripts/embed-models.js runs/benchmark/bandit-2026/policy.json runs/benchmark/supervised-2026/policy.json
node scripts/bundle.js
node --test
python -m unittest discover -s training -p "test_*.py" -v
```

模型反馈和验证数据都来自同一套手写规则。要研究人类训练效果，可以把新录像作为独立外部评估集，保留版本、卡等、塔兵、摆位和实际生效时间，先测误判无伤的比例。当前程序不会自动用玩家录像再训练。
