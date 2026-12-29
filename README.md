# Defense Lab · 皇室战争防守训练室

**v0.9**　[最优解预览 · Dashboard](docs/dashboard.md)　·　[Streamlit 源码 · App](streamlit_app.py)　·　[下载离线版 · Download HTML](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/raw/refs/heads/main/dist/DefenseCoach.html)　·　[中文](#中文)　·　[English](#english)　·　[数学模型 · Methods](#methods)　·　[实验结果 · Results](#results)　·　[复现 · Reproduce](#reproduce)

**[Python 服务器训练包 · DefenseTraining.zip](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/raw/refs/heads/main/dist/DefenseTraining.zip)**　·　[服务器运行说明 · Server guide](docs/server.md)　·　[四波结果 · Four-wave results](docs/sequence.csv)

**同样花 3 费下加农炮，晚 0.1 秒会多吃一锤吗？** 选好攻守牌，先判断自己能不能无伤赚费，再用命中记录、神经网络和自己的录像核对。

**Can a tenth of a second cost you a tower hit?** Choose a defense, inspect the hit sequence, compare learned policies, and check the estimate against your own replay.

**第一波省下 1 费，后面会付出多少塔血？** 在[四波规划](docs/dashboard.md)中固定首牌，让程序重新规划后续出牌。下图是本地运行截图。另见[单波时机热图](docs/timing-dashboard.png)。

**What does saving one elixir on the first wave cost later?** Fix the opening defense and compare the best continuation with both learned policies. The screenshots show the [local Streamlit app](streamlit_app.py).

[![四波规划界面展示最优出牌、圣水变化和策略对比。Four-wave plan, elixir balance and policy comparison.](docs/planner.png)](docs/dashboard.md)

## 中文

**看最优解。** 在 [Streamlit 分析页](docs/dashboard.md)选择「留炮防猪」。已知四波进攻时，163 条合法路线中有一条用火球 → 加农炮 → 滚木 → 火枪手，花 13 费挡住 15 费进攻，塔伤为零。把「逐波拆解」换成「首波 · 加农炮」，第一波也无伤，后面最少仍掉 951 点塔血。这里的最优限定在给定卡组、进攻、时机与规则内。

**自己做题。** 用浏览器打开 [DefenseCoach.html](dist/DefenseCoach.html) 即可离线练习。若 GitHub 显示源码，点 **Download raw file** 后再打开。开发者也可解压[源码](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/archive/refs/heads/main.zip)，直接打开 `index.html`。网页内置两份单步模型及标准、加练两份四波 Double DQN 模型，无需 Python、服务器或账号。

**连续防守，每组四波。** 如果第一波用火球能无伤解掉，但打完只剩一费，你会交吗？每次先选牌，作答后才能看到标准模型和加练模型在同一手牌、塔血和费用下会怎么选。「重做本组」复用起手和进攻顺序，可以只改变一次出牌决定，观察后面几波的差异。默认只抽取留出组，还可以切到全部适用进攻牌。

### 限时盲选 · 先做一组

点「限时盲选」，先试 **4 秒 × 20 题**，熟悉后切到 **2 秒 × 40 题**。每次从四张守牌和不出牌里选一项。先比总塔伤，同伤再比费用，并列都算对。结算会把多掉的塔血、多花的费用和超时分开，再把错题打乱，不限时重练。每题的守牌延迟写在题面，答题快慢只影响是否超时。[练习建议](docs/practice.md)

这版重新训练了两份单波模型和四波 Double DQN。用三组各 7,200 道新增留出题比较，单步强化学习的平均塔伤从 **379.66 降至 345.82**，平均防守费用从 **3.12 增至 3.25**。监督学习更愿意花费保塔。完整结果见[新旧同题比较](#results)。

### 第一练　让加农炮多打一发

![同费防守的五档时机对比。在规则模型中，目标从 1.0 秒提前到 0.8 秒，无伤档数由三档增至五档。Changing the target from 1.0 to 0.8 seconds increases modelled zero-damage outcomes from three to five.](docs/timing.svg)

1. 在「单防计算」点「恢复默认」，选择「单猪」。保留单塔、可拉扯、3.5 格接敌的默认条件。
2. 输入 **1.0 秒**，展开「查看数值和逐次命中」。炮在 4.90 秒打出第四发，4.95 秒被拆。把延迟加到 **1.1 秒**，第四发来不及，预计塔伤从 0 变为 317。两种方案的出费差都是 +1。
3. 回到 1.0 秒，设「操作时间浮动」为 **±0.2 秒**。五档中三档无伤，最坏漏 317 点，平均漏 126.8 点。点「试试 0.8 秒」，同样的浮动范围内五档都无伤。这里假定各档等可能，实际手速分布需另外测量。

### 第二练　用自己的录像检验模型

在「录像复盘」给攻方进入塔射程或落塔、守牌部署完成或法术命中分别打点，点「去校准」。回单防页核对攻守牌和条件，填入实际塔伤与匿名局号。同一局的所有波次共用一个编号。请把不同游戏版本、等级或塔兵的记录分开。**未知塔伤留空，确认无伤才填 0。**

没有录像也能展开「录像校准 → 查看合成示例」。这个独立示例包含四局八条人为设定的观测。原始平均绝对误差为 158.5 点，全样本拟合后为 39.625 点，逐局留出后为 79.25 点。后两个数字的差别说明，评价一个偏移量时，需要把它应用到拟合时没见过的对局。示例不会写进个人记录。

| 功能 | 练习内容 |
| --- | --- |
| 单防计算 | 124 张基础卡，任意攻守配对。比较自选八卡或全部卡牌、41 档生效时间、命中记录与出费差。可导出 CSV |
| 连续防守 | 四波共用塔血、费用和八卡队列。手牌随决策变化，支持导入 Python 训练的 `sequence-policy.json` |
| AI 选牌 | 在单步强化学习与监督学习间切换，查看同一组候选下的规则最优动作。可导入自己的 `policy.json` |
| 实战判断 | 经典 2.6 速猪的 20 道情境题。先口述位置、时机和补牌条件，再看三种方案的代价 |
| 记牌盲练 | 练习速猪和飞桶的四卡循环。分别判断关键牌是否回手，以及对手有没有费用打出 |
| 录像复盘与校准 | 区分主攻、法术、亡语等伤害。对单防样本计算误差、误判无伤率和逐局留出结果，支持本地 JSON 合并与导出 |

**如何读结果。** 无伤赚费需要威胁已化解、总塔伤为零、对方出费更高。野猪零锤却吃到地震、气球没投弹却被亡语炸塔，都有塔伤。费用差只统计出牌，未计返费、轮转、反打残兵。0.1 秒是输入步长，模型内部以 0.05 秒推进。实际寻路、碰撞、换锁、弹道和随机落点可能改变结果。

默认矩阵的 15,376 组中，8,201 组是局部估计，1,098 组是普通建筑进攻，492 组需要指定前置牌。标有「需复核」或缺条件的结果不能确认无伤。训练数据覆盖有完整反馈的 **63 种进攻牌**。仅比较基础形态，特殊机制见[覆盖表](docs/duels.md#读懂结果)。

[第一堂课](docs/practice.md) · [计算假设与卡表来源](docs/duels.md) · [CPU / CUDA、断点续训与模型导入](docs/training.md) · [校准说明](docs/calibration.md) · [题目与资料索引](coach/lessons.js)

## English

**Inspect an optimum.** The [Streamlit dashboard](docs/dashboard.md) enumerates 163 legal routes in the opening example. Fireball → Cannon → The Log → Musketeer spends 13 elixir against 15 and loses no HP. Force Cannon on the first wave and even the best continuation loses 951 HP. This hindsight result assumes a fixed schedule, timing, deck and rule model.

**Practice offline.** Download the [standalone HTML](https://github.com/The-Owl-of-Minerva/Clash-of-Royal-Attack-and-Defense-Stimulation/raw/refs/heads/main/dist/DefenseCoach.html) and open it in a browser. If GitHub shows source, choose **Download raw file**. Alternatively, open `index.html` from the extracted repository. Both editions include two one-step policies and two four-wave Double DQNs and work offline. The interface is in Chinese. Card search accepts English names.

**Open 连续防守 (four-wave defense).** Decide how much elixir to save for later. The standard and intensive models reveal their choices only after you commit. Use **重做本组** to replay the same opening hand and attacks with a different sequence of decisions. Practice on held-out attacks or on the full eligible pool. The Python training package runs independently of the browser.

### Try a timed hand

Open **限时盲选** and start with 20 questions at four seconds each. The fastest setting gives you two seconds per decision for 40 hands. Pick one of four cards (keys 1–4) or pass (0). Minimize tower damage, then cost. Ties count. The timer measures your decision time, while the printed delay determines when a card takes effect. Press N to advance. Review mistakes and timeouts without a clock before starting a new set.

The new models trained on 45,000 hands per split. On 7,200 additional held-out hands per split, the bandit reduced average tower damage from **379.66 to 345.82** and spent **0.12 more elixir** on average. See [same-hand comparisons](#results) for the trade-offs.

### Try the timing drill

1. Under **单防计算** (single-card defense), click **恢复默认** (reset) and **单猪** (Hog Rider). Leave one Princess Tower, a successful building pull and a 3.5-tile initial gap.
2. Set the effective delay to **1.0 s**. Open **查看数值和逐次命中** (hit log). The Cannon gets its fourth shot at 4.90 s and falls at 4.95 s. At **1.1 s** the fourth shot arrives too late. Estimated damage jumps from 0 to 317 HP. Both defenses save one elixir.
3. Return to 1.0 s. Set **操作时间浮动** (timing error) to **±0.2 s**. Three of five equally weighted delays give zero damage. The worst outcome is 317 HP and the mean is 126.8 HP. Click **试试 0.8 秒** to shift the entire window earlier. All five delays now give zero damage under the same assumptions.

### Check a prediction against a replay

Open **录像复盘** (replay review). Mark the attack reaching tower range or landing by the tower, then mark when the defense takes effect. Click **去校准** (calibrate), verify the cards and conditions, and enter the observed damage with an anonymous match ID. Keep all pushes from one match under one ID. Separate game versions, levels and tower types. Leave unknown damage blank. Enter 0 only after verifying a clean defense.

To see the workflow without a video, open **录像校准 → 查看合成示例** (calibration → synthetic example). Eight illustrative observations from four fictional matches give 158.5 HP of baseline mean absolute error, 39.625 HP after fitting on all observations and 79.25 HP when holding out each match in turn. The example is isolated from personal records.

| Feature | What to try |
| --- | --- |
| Single-card defense | Pair any two of 124 base cards. Compare your deck or the entire catalog across 41 delay settings. Inspect hits and export CSV |
| 连续防守 · Four-wave drill | Share tower HP, elixir and card order across four decisions. Import `sequence-policy.json` from Python |
| AI 选牌 · Policy comparison | Switch between a neural contextual bandit and supervised regression. Compare the top choice to the rule-based optimum or import `policy.json` |
| 实战判断 · Decisions | Work through 20 scenarios for Classic 2.6 Hog. Plan placement, timing and a follow-up before revealing three alternatives |
| 记牌盲练 · Card cycle | Track a key card in a Hog or Barrel deck and check whether the opponent can afford to play it |
| Replay review and calibration | Record direct, spell and death damage separately. Inspect errors with whole matches held out. Merge and export local annotations |

A clean positive trade requires a resolved threat, zero **total** tower damage and lower defensive spend. Elixir refunds, future rotation and counterpush value are outside the calculation. The 0.1 s grid uses a 0.05 s internal clock. Pathfinding, collisions, retargeting, projectile travel and random placement are approximated or omitted.

Of 15,376 default pairings, 8,201 are partial estimates, 1,098 have a passive building as the attacker and 492 need a preceding card. Treat **需复核** as a request to check the replay. The learning benchmark covers **63 attack types** with usable feedback. See the [rule model](coach/duel.js), [training code](training/), [calibration guide](docs/calibration.md) and [data sources](docs/duels.md).

## Methods

### 1. 出费与奖励 · Elixir and reward

令 $D$ 为本波单座塔伤，$C$ 为防守费用，$E$ 为对方出费。零伤时优先省费，漏伤时惩罚随损失增大。

Let $D$ be damage to one tower, $C$ the defensive cost and $E$ the attacking cost. The reward favors zero damage first, then cheaper defenses. The square root scales damage relative to 3,052 tower HP.

$$
\Delta E = E-C,\qquad
R(D,C)=
\begin{cases}
1-0.03C & D=0,\\
-\sqrt{D/3052}-0.03C & D>0.
\end{cases}
$$

训练时，四张候选牌外加不出牌组成动作集。$a=0$ 表示不出牌。规则对照只在可用动作中求最大回报。

Each training context offers four eligible cards and a pass action $a=0$. The rule oracle sees all available outcomes. The model scores each action. The timed drill uses a stricter damage-first rule and can disagree with the reward when all options leak.

$$
a_i^\star\in\arg\max_{a\in\mathcal A_i}R(D_{ia},C_{ia}),\qquad
\hat a_i=\arg\max_{a\in\mathcal A_i}Q_\theta(x_{ia}).
$$

### 2. 网络与训练 · Network and feedback

输入是 [60 个静态特征](coach/features.js)。增强档使用 96、64、32 个单元的三层 ReLU 网络和 Adam。两种输出分别直接预测净回报，或学习塔伤对应的得分，在选牌时再扣掉已知费用。后者将伤害项限制在合法区间内，避免重复计费。

A 60 → 96 → 64 → 32 → 1 ReLU network produces a scalar $f_\theta(x)$ from pre-outcome features. The direct head fits net reward. The damage head fits the damage term, clips it to the known range at decision time and subtracts the observed cost once. Neither output is a probability.

$$
y_{ia}^{(h)}=R_{ia}+h\cdot 0.03 C_{ia},\qquad
Q_{ia}^{(h)}=\begin{cases}
 f_\theta(x_{ia}) & h=0\quad (\text{reward}),\\
 \operatorname{clip}(f_\theta(x_{ia}),-1,1)-0.03 C_{ia} & h=1\quad (\text{damage}).
\end{cases}
$$

监督学习每次使用五个动作的全部标签。单步强化学习只拿到已选动作的回报。令 $S_i$ 为这次实际观察到的动作集合，基础损失与复练排序依据如下。

Supervision observes all five actions. A contextual bandit observes one selected action. For the observed set $S_i$, use mean squared error for training and the largest absolute error within that set to rank hands for replay.

$$
\mathcal L_h=\frac{\sum_i\sum_{a\in S_i}(f_\theta(x_{ia})-y_{ia}^{(h)})^2}{\sum_i |S_i|},\qquad
d_i=\max_{a\in S_i}|f_\theta(x_{ia})-y_{ia}^{(h)}|.
$$

每轮先保证每道训练题至少出现一次。每批按更新前的误差挑出难题，累计每轮额外复练 25%。单步模型复练原动作，不能偷看其他选项。探索率 $\epsilon_e$ 和学习率 $\eta_e$ 随轮次变化。

Each epoch covers every training hand once. Interleaved replay adds 25% more hands from high-error observations in each minibatch. Replaying a bandit decision reuses the exact observed action and label. The model explores uniformly with probability $\epsilon_e$ and otherwise takes the highest-scoring action. The learning rate follows a fixed cosine schedule, including after a restart.

$$
\epsilon_e=\max(0.12,0.85\cdot 0.91^{e-1}),\quad
\eta_e=\eta_1\left[0.55+0.45\cos\left(\pi\min\left(1,\frac{e-1}{H-1}\right)\right)\right].
$$

增强档 $H=150$，$\eta_1=0.0015$。复练增加了优化次数，未产生新的独立情境。监督学习每轮可见的动作标签数仍为单步方法的五倍。

The intensive run uses $H=150$ and $\eta_1=0.0015$. Repeated labels do not count as independent examples. The supervised model receives five times as many action labels per epoch.

### 3. 操作容错 · Timing robustness

$t$ 是目标档位，$r$ 是允许的浮动档数，二者单位均为 0.1 秒。窗口内各档等权。

The target $t$ and radius $r$ are integer ticks of 0.1 s. Within the available window, give every tick equal weight.

$$
W_r(t)=\{j\in\{0,\ldots,40\}:|j-t|\le r\},\quad
p_0(t)=\frac{\sum_{j\in W_r(t)}\mathbf 1\{D_j=0\}}{|W_r(t)|}.
$$

$$
\bar D(t)=\frac{1}{|W_r(t)|}\sum_{j\in W_r(t)}D_j,\qquad
D_{\max}(t)=\max_{j\in W_r(t)}D_j.
$$

当前档位在边界处截短。推荐仅比较完整且全部有效的窗口，按下式从左至右打破平局。

At a boundary, the displayed window shrinks. [Recommendations](coach/robustness.js) require a full window with every action active and every outcome resolved. For cursor $t_0$, minimize the following tuple lexicographically.

$$
t^\star=\operatorname*{arg\,min}_{t\ \mathrm{eligible}}^{\mathrm{lex}}
\left(-p_0(t),D_{\max}(t),\bar D(t),|t-t_0|,t\right).
$$

### 4. 录像校准 · Replay calibration

对实测塔伤 $y_i$，在 ±0.5 秒内拟合一个全局偏移。正值把计算时机向后移。偏移可能吸收摆位或模型误差，不能直接解释为人的反应时间。

For observed damage $y_i$, fit one global offset in ±0.5 s. A positive offset moves the model later. It can absorb placement or modelling error and does not identify human reaction time.

$$
\hat y_i(b)=D_i\bigl(\operatorname{clip}(t_i+b,0,40)\bigr),\qquad
\hat b_S\in\arg\min_{b\in\{-5,\ldots,5\}}
\sum_{i\in S}|y_i-\hat y_i(b)|.
$$

逐局留出时，每次排除与第 $i$ 条记录来自同一局的全部样本。至少两局有可用记录时才报告该结果。

For match ID $g_i$, fit on all other matches. [Leave-one-match-out validation](coach/calibration.js) requires at least two usable matches. Errors below use prediction minus observation.

$$
S_{-g_i}=\{k:g_k\ne g_i\},\qquad
e_i=\hat y_i(\hat b_{S_{-g_i}})-y_i.
$$

$$
\mathrm{MAE}=\frac1n\sum_i |e_i|,\qquad
\mathrm{RMSE}=\sqrt{\frac1n\sum_i e_i^2},\qquad
\mathrm{Bias}=\frac1n\sum_i e_i.
$$

误判无伤率的分母只包括预测无伤的样本。没有预测无伤时显示空值。

Among zero-damage predictions, the false-safe rate measures how often damage actually occurred. It is undefined if there are no zero-damage predictions.

$$
\mathrm{FalseSafe}=
\frac{\sum_i \mathbf 1\{\hat y_i=0,\ y_i>0\}}
{\sum_i\mathbf 1\{\hat y_i=0\}}.
$$

### 5. 连续防守 · Masked Double DQN

一次练习含四个独立的单防情境。每波至多出一张牌，也可跳过。上一波的单位不进入下一波。塔血、圣水和手牌队列跨波保留。初始塔血 3,052，圣水从 4 到 10 均匀抽取。每次使用一张牌，队首补到原槽，打出的牌排到队尾。前三波结束时各回复 1–4 费，回复量在当前决策前公开。我方塔血归零或答完四波即结束。

Each episode contains up to four separate one-card exercises. Only tower HP, elixir and card order carry over. Drawing a card replaces the played slot and moves the used card to the back of the queue. Passing preserves the hand. Starting elixir is uniform from 4 to 10. Recovery is an abstract 1–4 elixir between waves, known before choosing. Later attacks are hidden.

令 $H_t$、$B_t$ 为剩余塔血与圣水，$I_t$ 为本波后的回费，$d_t$ 为实际扣除的塔血。

Let $H_t$ denote tower HP, $B_t$ the elixir balance and $I_t$ the recovery budget. The last wave has no recovery.

$$
d_t=\min(H_t,D_t),\qquad H_{t+1}=H_t-d_t,\qquad
B_{t+1}=\min(10,B_t-C_t+I_t\mathbf 1\{H_{t+1}>0\}).
$$

$$
r_t=R(d_t,C_t)-\mathbf 1\{H_{t+1}=0\},\qquad
G_0=\sum_{t=0}^{T-1}\gamma^t r_t,\quad T\le4,\quad\gamma=0.95.
$$

[规则表](training/waves.py)屏蔽无法确认结果、未生效或付不起费用的动作。可选动作集始终包含不出牌。网络输入为单步的 60 项特征加 16 项资源与手牌特征，包括在手标记及下一张牌费用。模型看不到完整抽牌顺序、未来进攻或当前的结算标签。

[Action masks](training/waves.py) require supported outcomes, successful activation and affordable cost. Pass is always available. The network gets 60 static features plus 16 resource and hand features, including the next draw's cost. The complete queue, upcoming attacks and outcome labels are hidden. Feasibility screening still depends on the rules.

[在线网络](training/sequence.py)在合法动作中选择下一步，冻结的目标网络估计该动作的价值。终止时只用即时回报。

The [online network](training/sequence.py) chooses a legal next action. The frozen target network values that action. Terminal steps receive no bootstrap contribution.

$$
a'=\arg\max_{a\in\mathcal A(s')}Q_\theta(s',a),\qquad
y=r+\gamma(1-\mathrm{done})Q_{\bar\theta}(s',a').
$$

$$
\mathcal L_{\mathrm{DDQN}}=\frac{1}{|\mathcal B|}\sum_{(s,a,r,s',\mathrm{done})\in\mathcal B}
\left(Q_\theta(s,a)-y\right)^2.
$$

加练模型的网络宽度为 76 → 64 → 32 → 1，采用 Adam，学习率 0.001，每 120 次更新同步目标网络。每轮按 $\epsilon_e=\max(0.08,0.85\cdot0.90^{e-1})$ 探索。缓存最多保留 65,536 条转移。

The intensive 76 → 64 → 32 → 1 network uses Adam at 0.001, hard target updates every 120 optimizer steps and uniform replay from the latest 65,536 transitions. Each collection step covers up to 256 active episodes, followed by two updates from batches of 512 once the buffer is ready.

### 6. 最优路线与首牌代价 · Optimal paths and first-action cost

给定四波进攻，令 $\mathcal P$ 为所有合法终止路线，$D$ 为总塔伤，$T$ 为实际经历波数，$C$ 为总花费。默认目标从左到右逐项比较。固定首牌 $a$ 后，重新搜索所有合法后续动作。

For a known schedule, [the planner](dashboard/planner.py) ranks all terminal paths by total damage, waves reached, spend and discounted return, in that order. Constraining the first action measures the extra HP lost even after reoptimizing subsequent moves.

$$
p^\star\in\arg\min_{p\in\mathcal P}^{\mathrm{lex}}
\bigl(D(p),-T(p),C(p),-G_0(p)\bigr)
$$

$$
\Delta D(a)=\min_{p\in\mathcal P:\,a_1(p)=a}D(p)-D(p^\star)
$$

上式的非负塔伤差只适用于默认保塔目标。选择回报模式时排序改为 $(-G_0,D,C)$。四波规划可以预知后续进攻，Double DQN 只能使用当下观测。单题对照用于复盘，跨组表现见下表。

The nonnegative damage gap applies to the default objective. Return mode ranks by $(-G_0,D,C)$. The planner sees future attacks. The learned policies act on current observations. The benchmark below measures performance across schedules.

## Results

### 四波任务 · Four-wave benchmark

经典速猪卡组、单塔支援、允许建筑拉扯，保留至少四张守牌有完整时序且能生效的场景。默认有 2,270 个进攻牌与延迟组合，60 种进攻牌按 42 / 9 / 9 分组。标准档每个种子训练 40 轮，每轮 1,024 组。加练档每个种子训练 120 轮，每轮 4,096 组，累计 491,520 组，训练量为原来的 12 倍。按验证集平均折扣回报选轮次，再用每种子 1,800 组留出问题比较四种策略。

Classic 2.6 Hog, one supporting tower and successful pulls give 2,270 attack–delay pairs. Each retains at least four supported defenders in the full deck. The 60 attacking cards split into 42 / 9 / 9 identities. Each intensive run covers 120 epochs of 4,096 episodes, up from 40 epochs of 1,024 in the standard setting. Validation return selects the checkpoint. All strategies see the same 1,800 test schedules within each seed. The table averages three splits for the [standard](docs/sequence-standard.csv) and [intensive](docs/sequence.csv) runs.

| 策略 · Policy | 守完四波 · Survival | 整组无伤 · Clean | 总塔伤 · HP lost | 总花费 · Cost | 折扣回报 · Return |
| --- | ---: | ---: | ---: | ---: | ---: |
| 标准 · Double DQN | 49.09% | 1.13% | 2,337.29 | 7.95 | −0.696 |
| 加练 · Intensive Double DQN | 48.61% | 1.04% | 2,336.26 | 8.07 | −0.722 |
| 即时规则贪心 · Greedy | 56.07% | 1.69% | 2,211.21 | 7.04 | −0.534 |
| 随机合法动作 · Random legal | 23.52% | 0.09% | 2,779.28 | 5.27 | −1.610 |
| 始终不出牌 · Pass | 8.13% | 0.00% | 2,986.62 | 0.00 | −2.107 |

**加练后没有稳定提升。** 2027 和 2028 划分的保塔率上升，2026 划分从 44.17% 降至 39.89%。三组平均保塔率下降 0.48 个百分点，平均折扣回报也降低了。两种模型均未超过能直接看到当前动作结算结果的贪心对照。网页保留 2026 标准模型，答题后并列显示 2026 加练模型的选择。每波按你的出牌推进，两份模型都只评价你当时的局面。导入自训模型后不做跨卡组对比。

**Interpretation.** Double DQN survived more often than random play. The greedy baseline did better using privileged access to every current legal action's immediate reward. Neither policy sees future attacks. Early losses remain in the denominator and can lower total spend. The intensive policy gained survival on two splits but lost on the 2026 split, with lower mean survival and return overall. The page keeps both 2026 checkpoints for side-by-side decisions on the same pre-play state. Only your own action advances the exercise. These figures measure synthetic exercises.

### 单波新旧模型做同一批题 · Comparing one-step versions on identical hands

固定数据种子 2026，生成 63,000 个不同情境。前 12,600 条逐行复现旧版。对 2026、2027、2028 三个划分，按进攻牌分组，每组 45 / 9 / 9 种，分别对应训练 45,000、验证 9,000、测试 9,000 题。每组测试集含 1,800 道旧题和 7,200 道新增题。测试进攻牌可以作为守牌在训练中出现。

The Python generator reproduced the 63,000-hand training file byte for byte. The original 12,600 hands form a verified prefix after the header. Each row below compares both versions on the same hands, then averages the three split-level metrics equally. The additional hands share the same held-out attack identities as the original hands. Splits may overlap. Reports for [2026](docs/transfer.json), [2027](docs/transfer-2027.json) and [2028](docs/transfer-2028.json) include attack-level paired intervals.

| 情境 · Hands per split | 模型 · Policy | 塔伤 · HP ↓ | 花费 · Cost ↓ | 无伤率 · Zero ↑ | 无伤赚费率 · Clean trade ↑ | 回报 · Reward ↑ |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 旧题 1,800 · Original | 单步 · Bandit | 373.43 → 348.34 | 3.05 → 3.18 | 54.91% → 54.94% | 17.37% → 18.14% | 0.2513 → 0.2551 |
| 旧题 1,800 · Original | 监督 · Supervised | 356.80 → 331.15 | 3.31 → 3.52 | 54.96% → 55.22% | 16.67% → 16.04% | 0.2493 → 0.2538 |
| 新题 7,200 · Additional | 单步 · Bandit | 379.66 → 345.82 | 3.12 → 3.25 | 54.74% → 54.97% | 15.79% → 17.02% | 0.2455 → 0.2548 |
| 新题 7,200 · Additional | 监督 · Supervised | 361.41 → 338.62 | 3.38 → 3.59 | 54.75% → 54.95% | 15.34% → 14.72% | 0.2438 → 0.2468 |

**从左到右为 v0.6 / v0.7 共用的单波基线 → v0.8。** 新题上，单步模型平均少掉 33.84 点塔血，多花 0.12 费，无伤赚费率上升 1.22 个百分点。监督模型少掉 22.79 点，多花 0.21 费，无伤赚费率下降 0.62 个百分点。各组表现有差异，例如 2028 组的监督模型在新题上平均多掉 1.87 点。差值按未四舍五入的数值计算。

**Each arrow runs from the v0.6 / v0.7 baseline to v0.8.** The bandit cut damage by 8.91% on additional hands while spending more. Its clean-trade rate rose by 1.22 percentage points. Supervision lost less HP on average but its clean-trade rate fell by 0.62 points. Changes use unrounded values. More training did not help every split.

### 单波增强档 · Intensive one-step training

共完成 **12 次 CPU 训练**，涵盖三种划分、两种反馈方式和两种输出，每次 150 轮。计入复练，每个模型累计练习 $(45{,}000+11{,}250)\times150=8{,}437{,}500$ 次，是旧版单次训练 450,000 次的 **18.75 倍**，共执行 33,000 次参数更新。测试集不参与轮次或输出选择。

All 12 runs completed 150 epochs. For each split and learning method, validation reward selects the checkpoint and head. The bundled pair uses the prespecified 2026 split. Validation peaked at **epoch 4** for the bandit (damage) and **epoch 3** for supervision (reward). At epoch 150, validation rewards had dropped from 0.2409 to 0.1963 and from 0.2364 to 0.2079 respectively. See [all candidates](docs/selection.csv) and [test results](docs/benchmark.csv).

以下为每组全部 9,000 道测试题上各项指标的三组均值。无伤率使用全部测试题。无伤赚费率只在不出牌会掉血的情境上统计，三组分母为 7,838、7,999、9,000。

These averages use the full 9,000 test hands per split. A clean trade requires playing a cheaper card and taking zero damage on a hand where passing would have cost HP.

$$
T=\{i:D_{i0}>0\},\qquad
\mathrm{CleanTrade}=\frac{\sum_{i\in T}\mathbf 1\{D_{i\hat a_i}=0,\ 0<C_{i\hat a_i}<E_i\}}{|T|}.
$$

| 选牌方式 · Policy | 平均塔伤 · HP ↓ | 费用 · Cost ↓ | 无伤 · Zero ↑ | 无伤赚费 · Clean trade ↑ | 回报 · Reward ↑ |
| --- | ---: | ---: | ---: | ---: | ---: |
| 单步强化学习 · Neural bandit | 346.32 | 3.23 | 54.97% | 17.24% | 0.2548 |
| 监督学习 · Supervised | 337.12 | 3.57 | 55.00% | 14.99% | 0.2482 |
| 随机 · Uniform random | 749.47 | 3.08 | 32.58% | 6.77% | −0.1285 |
| 最低费 · Cheapest card | 789.25 | 2.24 | 29.73% | 13.73% | −0.1484 |
| 不出牌 · Pass | 1297.68 | 0.00 | 8.01% | 0.00% | −0.4964 |
| 已知回报 · Rule oracle | 294.99 | 2.84 | 55.68% | 24.17% | 0.2892 |

### 内置模型的配对比较 · Bundled policies

下表只用 2026 划分的 9,000 题，比较新版单步与新版监督模型，固定权重后按进攻牌配对重抽样 5,000 次。

The [paired report](docs/paired.json) compares the two new policies on the 2026 split. Sample nine held-out attack identities with replacement 5,000 times, retaining all hands for each sampled identity. Both policies use the same draws.

| 指标 · Metric | 单步 − 监督 · Bandit − supervised | 95% 百分位区间 · Percentile interval |
| --- | ---: | ---: |
| 平均塔伤 · Mean HP lost | +11.76 | [+4.47, +22.22] |
| 平均费用 · Mean cost | −0.266 | [−0.421, −0.135] |
| 无伤率 · Zero damage | −0.23 pp | [−0.42, −0.06] pp |
| 无伤赚费率 · Clean trade | +3.20 pp | [+0.47, +6.55] pp |
| 回报 · Reward | +0.00150 | [−0.00550, +0.00849] |

若 $m_g$ 为组 $g$ 在重抽样中出现的次数，$S_{g,L},S_{g,R}$ 为该组两模型的指标总和，$n_g$ 为合格样本数，则每次配对差为

For multiplicities $m_g$, left and right group totals $S_{g,L},S_{g,R}$ and eligible counts $n_g$, the resampled difference is

$$
\Delta^\ast=\frac{\sum_g m_g(S_{g,L}-S_{g,R})}{\sum_g m_g n_g},\qquad
I_{95}=[q_{0.025}(\Delta^\ast),q_{0.975}(\Delta^\ast)].
$$

**用哪个模型？** 看重省费时先试单步模型，愿意多交费用来保塔时对照监督模型。两者在首组测试上的回报差区间包含零。九种留出进攻牌、同一套合成规则、未校正的多项比较，无法推断实战胜率。

**Choosing a model.** Try the bandit for lower spend and compare supervision for tower preservation. The reward interval includes zero. These exploratory intervals cover nine attack clusters, with no adjustment for multiple comparisons or retraining uncertainty. All outcomes come from the offline rules. No ladder win rates were measured.

## Reproduce

**可视化网页 · Streamlit dashboard**

从完整仓库根目录运行。网页可以直接加载内置模型，无需预先训练。[双语使用说明](docs/dashboard.md)包含两种模式和导出字段。

Use the full repository with Python 3.12. Both four-wave models are bundled. The standalone training ZIP contains the trainer only.

```bash
python -m pip install -r requirements.txt
python -m streamlit run streamlit_app.py
```

**本地训练 · Local CPU.** 在项目根目录执行。也可解压 [Python 训练包](dist/DefenseTraining.zip)，进入包含 `training/` 的目录。训练只需 Python 3.11 / 3.12 和 NumPy，服务器不需要 Node.js。每个新任务使用空目录。

**训练一份增强版单步模型 · Train one intensive bandit**

安装依赖后，在仓库根目录执行。完整单波实验需要训练 12 份模型，只训练一个模型用下面的命令即可。网页已内置两份精选权重，直接练习不需要重训。

The following commands train the 2026 damage-head bandit only. The browser includes both selected one-step policies and the four-wave model.

```bash
python -m pip install -r training/requirements.txt
python -m training.run --device cpu --profile intensive --algorithm bandit --head damage --out runs/intensive
```

**四波增强档 · Four-wave intensive run**

Run from the repository root or the extracted Python package with Python 3.11 or 3.12. Use an empty output directory for each new run. NumPy is sufficient for CPU training.

```bash
python -m pip install -r training/requirements.txt
python -u -m training.sequence --device cpu --profile intensive --out runs/series
python -m training.sequence --out runs/series --evaluate
```

连续防守页导入 `runs/series/sequence-policy.json`。要续训到 180 轮，使用 `python -m training.sequence --device cpu --resume --epochs 180 --out runs/series`。多种子实验用 `python -m training.sequence_benchmark --profile intensive --device cpu --out runs/four-wave`。

Load `runs/series/sequence-policy.json` under **连续防守 → 导入模型**. The [server guide](docs/server.md) covers larger GPU batches, SSH sessions, custom decks, resuming and multi-seed runs.

**单步模型 · Single-step policies**

```bash
python -m training.run --device cpu --algorithm bandit --epochs 40 --out runs/local
python -m training.run --device cpu --data runs/local/data.jsonl --algorithm supervised --epochs 40 --out runs/full
```

将 `runs/local/policy.json` 或 `runs/full/policy.json` 导入「AI 选牌 → 导入模型」。续训的轮数是目标总轮次。

Import either `policy.json` under **AI 选牌 → 导入模型**. For resuming, `--epochs` is the target total. The second command evaluates the best exported weights.

```bash
python -m training.run --out runs/local --device cpu --resume --epochs 80
python -m training.run --out runs/local --evaluate
```

**服务器 · GPU.** 将 [DefenseTraining.zip](dist/DefenseTraining.zip) 上传并解压，在已配置 [PyTorch CUDA](https://pytorch.org/get-started/locally/) 的 Python 环境执行。前两行用于连续防守，后两行用于单防监督学习。

Extract the training ZIP and run these commands in a CUDA-enabled PyTorch environment. Data generation and training both run in Python. No web port is required. The CUDA path has not been verified on physical GPU hardware in this release.

```bash
python -m pip install -r training/requirements.txt
python -u -m training.sequence --device cuda --episodes 8192 --collect 512 --batch 1024 --capacity 65536 --epochs 100 --out runs/gpu-series
python -m training.build_data --contexts 63000 --seed 2026 --out runs/shared.jsonl
python -m training.run --device cuda --data runs/shared.jsonl --algorithm supervised --profile intensive --head reward --out runs/gpu
```

**复现实验 · Rebuild the benchmark.** 先跑三组各四次训练，再复算首组的配对区间。

For the four-wave benchmark, run `python -m training.sequence_benchmark --device cpu --profile intensive --out runs/four-wave`. The first command below fits 12 one-step candidates, two at a time on CPU. Use `--jobs 1` to reduce memory use. The second compares the selected pair on the first holdout. See the [training guide](docs/training.md) to reproduce comparisons with v0.6 or run the optional 252,000-hand profile.

```bash
python -m training.benchmark --device cpu --profile intensive --jobs 2 --out runs/benchmark
python -m training.paired --data runs/benchmark/benchmark.jsonl --left runs/benchmark/bandit-2026/policy.json --right runs/benchmark/supervised-2026/policy.json --draws 5000 --seed 2026 --out runs/paired.json
```

**网页开发工具 · Web development only.** 以下脚本位于完整仓库，需 Node.js 20+。训练包独立运行。 The following optional tools need the full repository and Node.js 20+. They are independent of server training.

**单防与校准 · Timing and calibration.** 第三行直接使用合成示例。第四行读取个人校准数据。

The third command runs the synthetic example. The fourth requires your local calibration export, available via **录像校准 → 导出校准数据**.

```bash
node scripts/matrix.js --attack "Hog Rider" --defense Cannon --sweep --out timing.csv
node scripts/matrix.js --out single-defense.csv
node scripts/calibrate.js --demo
node scripts/calibrate.js defense-calibration.json > calibration-report.json
```

**开发 · Development.** 修改源码后重新生成离线版和图表。

Rebuild the offline bundle and the figure after source changes, then run the checks.

```bash
node scripts/bundle.js
node scripts/timing-figure.js
python scripts/package-training.py
node --test
python -m unittest discover -s training -p "test_*.py" -v
```

## 数据与隐私 · Data and privacy

卡牌数值来自 2026 年 12 月的 11 级基础卡快照，来源和局限列在[数据说明](docs/duels.md#资料与版本)。原始录像只在本机播放。复盘笔记导出含文件名和决策点，校准数据导出仅含匿名编号、牌名、七项条件和实测塔伤。浏览器可能清除本地数据，请提前备份。校准不修改原记录或网络参数。

The level-11 base-card snapshot dates to December 2026. See [sources and assumptions](docs/duels.md#资料与版本). Video stays on your device. Replay notes include file metadata and decision times. Calibration exports contain IDs, cards, conditions and observed damage only. Back up local records before switching browsers. Calibration leaves original observations and neural weights unchanged.

Streamlit 版的输入和可选模型文件由运行网页的 Python 进程处理。若部署到远程服务器，上传的模型会发送到该服务器。网页不会主动保存权重到磁盘。离线 HTML 版可在本地使用。

Streamlit processes inputs and optional model uploads in its Python process. A hosted instance receives the uploaded file. The app does not write those weights to disk. The standalone HTML runs locally.

本项目供玩家赛后学习，不接入游戏客户端。非官方玩家项目，未获 Supercell 赞助或背书。

This unofficial fan project is for study between matches. It does not connect to the game client. It is unaffiliated with Supercell. [Fan Content Policy](https://supercell.com/en/fan-content-policy/) · [Archive](archive/v0.1/)
