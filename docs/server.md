# Defense Lab 0.8 · Python 服务器训练包

[English](#english) · [GitHub](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation) · [离线训练器 / Offline HTML](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/raw/refs/heads/main/dist/DefenseCoach.html)

## 直接运行

下载 [DefenseTraining.zip](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/raw/refs/heads/main/dist/DefenseTraining.zip)，上传到服务器工作目录。你也可以只复制仓库里的 `training/` 目录。**所有训练命令从包含 `training/` 的父目录执行。** 使用 Python 3.11 或 3.12。CPU 只需 NumPy。样本生成、特征提取、训练、断点和复评均可在没有 Node.js、网页或游戏客户端的环境中运行。

### 1. 解压和安装

```bash
python -m zipfile -e DefenseTraining.zip defense-lab
cd defense-lab
python -m pip install -r training/requirements.txt
```

若用现成 GPU 镜像，在预装 PyTorch 的 Python 环境内执行。若没有 PyTorch，按 [PyTorch 安装选择器](https://pytorch.org/get-started/locally/) 选择对应的 CUDA 构建。可用以下命令确认当前 Python 能调用显卡。

```bash
python -c "import torch; print(torch.__version__, torch.cuda.is_available()); print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU only')"
```

### 2. 选一个任务

| 想研究的问题 | 入口 | 下载哪个文件 | 网页导入位置 |
| --- | --- | --- | --- |
| 四波之间如何留费、过牌和保塔 | `training.sequence` | `sequence-policy.json` | 连续防守 → 导入模型 |
| 一波中只能观察所选动作的回报 | `training.run --algorithm bandit` | `policy.json` | 单防计算 → AI 选牌 → 导入模型 |
| 一波中能观察所有候选的回报 | `training.run --algorithm supervised` | `policy.json` | 单防计算 → AI 选牌 → 导入模型 |

**四波练习，增强档。** 固定种子 2026，120 轮，每轮 4,096 组。每组最多四波。每轮结束保存可恢复的检查点，按留出验证组的折扣回报选模型。

```bash
python -u -m training.sequence --device cpu --seed 2026 --profile intensive --out runs/series
```

四波增强档使用 76 → 64 → 32 → 1 的网络，每次采集最多 256 组，每批更新使用 512 条经验，最多保留 65,536 条转移。每个种子训练 491,520 组，是原 40 × 1,024 基准的 12 倍。显式参数优先于预设，例如加 `--epochs 2` 可以先跑两轮。多种子程序和单独训练都可指定 `--profile intensive`。可选 `marathon` 设为 240 轮、每轮 8,192 组，本次未执行完整长跑。

**GPU 服务器，较大批量示例。** 下列参数用于扩大单批计算量。训练速度与硬件有关，默认小网络也可用 CPU。首次生成规则表由 CPU 完成。显式要求 CUDA 时若显卡不可用会停止，`auto` 可退回 CPU。本版在 CPU 上验证，未实测 CUDA 吞吐量或显存需求。

```bash
python -u -m training.sequence --device cuda --episodes 8192 --collect 512 --batch 1024 --capacity 65536 --eval-episodes 4096 --epochs 100 --out runs/gpu
```

需要断开 SSH 时，可以在 Linux 的 tmux 中启动，或用下列命令代替前一条。把输出和日志保存在持久盘，停止租机前下载所需文件。

```bash
mkdir -p runs
nohup python -u -m training.sequence --device cuda --episodes 8192 --collect 512 --batch 1024 --capacity 65536 --eval-episodes 4096 --epochs 100 --out runs/gpu > runs/gpu.log 2>&1 &
tail -f runs/gpu.log
```

**自选八卡。** 依照 `training/cards.json` 的英文 `id` 输入八张不同的基础卡。部分特殊机制缺乏可靠标签，某些组合可能没有足够的可用进攻牌。卡组与策略权重一起导出。以下命令演示如何更换防守卡组。

```bash
python -m training.sequence --device cpu --deck "Knight" "Musketeer" "Tesla" "Fireball" "The Log" "Ice Spirit" "Skeletons" "Archers" --epochs 40 --out runs/deck2
```

**单步强化学习与监督对照。** 两次训练共用同一份 Python 生成的情境。可把 `cpu` 改为 `cuda`。

```bash
python -m training.build_data --contexts 63000 --seed 2026 --out runs/shared.jsonl
python -m training.run --device cpu --algorithm bandit --data runs/shared.jsonl --profile intensive --head damage --out runs/bandit
python -m training.run --device cpu --algorithm supervised --data runs/shared.jsonl --profile intensive --head reward --out runs/full
python -m training.paired --data runs/shared.jsonl --left runs/bandit/policy.json --right runs/full/policy.json --out runs/paired.json
```

单波增强档从 63,000 题中分出 45,000 题用于训练，每轮另复练 11,250 道高误差题，运行 150 轮。单步模型只复用已选动作。直接预测净回报用 `--head reward`，预测塔伤得分再扣已知费用用 `--head damage`。最大档 `--profile marathon` 可生成 252,000 个情境，训练 300 轮，本次未完整运行。指定 `--data` 后以文件实际规模为准。

### 3. 续训、复评和多种子实验

在四波任务中，原目录里的 `bank.npz` 保存情境表，`last.npz` 包含最近一轮结束后的在线网络、目标网络、Adam 状态、回放缓冲区和已选最佳模型。`history.json` 记录每轮误差与验证回报。`sequence-metrics.json` 包含四种策略在同一组测试问题上的结果。

```bash
python -m training.sequence --device cpu --out runs/series --resume --epochs 180
python -m training.sequence --out runs/series --evaluate
python -m training.sequence --device cpu --bank runs/series/bank.npz --out runs/new-seed --seed 2027 --epochs 40
```

续训传目标总轮数，原配置从检查点恢复，省略 `--profile`。示例 GPU 任务已经跑完 100 轮时，可用 `--device cuda --out runs/gpu --resume --epochs 150`。保留整个目录。首轮结束前中断时还没有检查点，可以换新目录用 `--bank` 复用生成好的表。换硬件、数值库或计算后端可能带来浮点差异。复评用导出的最佳轮次参数在 CPU 上计算。

一次复现三种划分的实验，默认种子为 2026、2027、2028。使用全新的输出目录。

```bash
python -m training.sequence_benchmark --profile intensive --device cpu --out runs/four-wave
python -m training.benchmark --profile intensive --device cpu --out runs/one-step
```

单波基准为两种算法各训练两种输出方式，按验证回报选优，生成 `selection.csv`。若需续训，使用 `reward/` 或 `damage/` 下的原始候选目录。两份汇总为 `runs/four-wave/sequence.csv` 和 `runs/one-step/summary.csv`。可与仓库内的 `docs/sequence.csv` 和 `docs/benchmark.csv` 对照。可选测试命令为 `python -m unittest discover -s training -p "test_*.py" -v`。

## 研究设计

- 每组独立抽取四个单防题，进攻牌均匀采样，再从该牌可用时机中均匀抽取。固定单塔支援、允许建筑拉扯、接敌距离 3.5 格，每波至多一张守牌。每波结算后不保留单位、位置和状态效果。
- 初始塔血 3,052，初始圣水在 4 至 10 的整数中均匀抽取。八张牌打乱，前四张在手，后四张排队。每波可不出牌。打出的牌入队尾，队首补回原槽。前三波的回费独立均匀抽取 1 至 4，选牌前可见，圣水上限 10。塔血归零或第四波结束时停止。
- 除不出牌外，至少四张卡组牌需要有完整标签并能生效，才保留该情境。手牌还要满足费用限制。网络看不到未来攻击和结算值，但动作筛选依赖规则。研究的是有规则辅助的决策。回费为抽象的波间预算，未拟合真实时间曲线。
- 默认 76 → 48 → 24 → 1 的共享动作价值网络。60 个静态特征之外加入塔血、费用、剩余波数、本波后收入、出牌后余费、预计溢出、手牌总费、下一张牌费用与八个在手标记。队列完整顺序对模型不可见。
- 训练用 Double DQN、均匀经验回放和 Adam。折扣 0.95，每 120 次梯度更新同步目标网络。默认缓存 16,384 条转移，每次收集最多 128 组当前决策，随机抽取 256 条经验更新两次。无伤得 1 分，否则扣除实际损失占满血比例的平方根。每费扣 0.03 分，塔被打掉额外扣 1 分。
- 每种子按进攻牌划分训练、验证与测试。默认八卡有 60 种进攻牌、2,270 个攻方与延迟组合，划分为 42 / 9 / 9 种。规则贪心能直接看到本波所有合法动作的即时回报，无法看到未来进攻。单波无伤率和四波整组无伤率有不同分母。所有数据为合成题，不能解释为实战胜率。

## English

**Run from the folder containing `training/`.** Extract this ZIP with `python -m zipfile -e DefenseTraining.zip defense-lab`, enter `defense-lab` and install `python -m pip install -r training/requirements.txt`. Python 3.11 or 3.12 with NumPy is sufficient for CPU work. The server needs no Node.js, browser, web port or remote service. For CUDA use a compatible PyTorch environment. Explicit `--device cuda` fails if no GPU is available. This release was checked on CPU.

```bash
python -m training.sequence --device cpu --profile intensive --out runs/series
python -m training.sequence --out runs/series --evaluate
python -m training.sequence --device cpu --resume --epochs 180 --out runs/series
```

The intensive preset trains 4,096 four-wave episodes for each of 120 epochs. For the one-step task, use `python -m training.run --profile intensive --head damage --algorithm bandit --out runs/strong` for 63,000 hands split by attack identity. Each epoch replays an additional 25% of high-error observations. The optional marathon presets have not been benchmarked. Omit `--profile` when resuming or evaluating.

Use a fresh output directory for a new run. Resume with the target total epoch count and preserve the full output folder. If training stopped before the first epoch finished, pass the completed `bank.npz` via `--bank` to a fresh run. `python -m training.sequence --help` lists the replay, target and network parameters. The larger GPU example above increases collection and minibatch sizes. No speedup is assumed.

Each episode is a sequence of up to four independent, rule-labelled one-card exercises. Tower HP, elixir, hand and queue carry over. Units do not. Each gap restores a disclosed, uniformly sampled 1–4 elixir up to the cap of 10. The model sees the current attack, resource features, the hand and the cost of the next card. Future attacks are hidden. The rule model supplies eligibility masks. The one-step greedy baseline can see current action outcomes. The default deck yields 60 attack identities split 42/9/9 by identity for training, validation and testing.

Download `runs/series/sequence-policy.json` for **连续防守 → 导入模型**. For one-step training use `python -m training.run --algorithm bandit --device cpu --out runs/local` or replace `bandit` with `supervised` in a different output folder. Load that run's `policy.json` into **单防计算 → AI 选牌 → 导入模型**. Keep checkpoints private and back up results from rented instances. Only the exported JSON is needed for inference.

The [project README](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation#methods) contains the equations and comparisons. All numeric results concern synthetic exercises. The project is unaffiliated with Supercell.
