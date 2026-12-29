"""Masked Double DQN for four-wave defensive decisions, with portable checkpoints.

python -m training.sequence --device cpu --epochs 30 --out runs/series
python -m training.sequence --out runs/series --resume --epochs 60
python -m training.sequence --out runs/series --evaluate
"""
import argparse
import json
from pathlib import Path
import sys

from .run import atomic_write, save_json
from .experiment import compact_layers, export_scores
from .network import build
from .waves import CLASSIC, NAMES, HORIZON, HP, WIDTH, build_bank, load_bank, store_bank, utility, check_deck
import numpy as np

FORMAT = 'defense-sequence-v1'
DEFAULTS = dict(seed=2026, hidden=[48, 24], gamma=.95, lr=.001, episodes=1024,
                eval_episodes=1800, collect=128, batch=256, capacity=16384, target_every=120,
                updates=2)
PROFILES = {
    'standard': dict(epochs=30),
    'intensive': dict(epochs=120, episodes=4096, collect=256, batch=512, capacity=65536,
                      hidden=[64, 32]),
    'marathon': dict(epochs=240, episodes=8192, collect=512, batch=1024, capacity=131072,
                     hidden=[96, 64, 32]),
}


def arguments(argv=None):
    parser = argparse.ArgumentParser(description='Four-wave defense training • Python CPU / CUDA',
                                     formatter_class=argparse.ArgumentDefaultsHelpFormatter)
    parser.add_argument('--out', type=Path, default=Path('runs/series'), help='Run directory')
    parser.add_argument('--device', choices=['auto', 'cpu', 'cuda'], default='auto', help='Optimizer backend')
    parser.add_argument('--profile', choices=PROFILES, help='Presets for new runs only')
    parser.add_argument('--epochs', type=int, help='Total training epochs, default 30 for standard')
    parser.add_argument('--deck', nargs=8, metavar='ID', help='8 English card IDs (default Classic 2.6)')
    parser.add_argument('--bank', type=Path, help='Reuse a generated bank.npz for a new experiment')
    parser.add_argument('--hidden', type=int, nargs='+', help='Hidden widths, default 48 24')
    for key in DEFAULTS:
        if key != 'hidden':
            parser.add_argument('--'+key.replace('_', '-'), type=type(DEFAULTS[key]),
                                help=f'{key}, default {DEFAULTS[key]}')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--resume', action='store_true', help='Continue from last.npz')
    mode.add_argument('--evaluate', action='store_true', help='Re-evaluate exported weights on the fixed CPU holdout')
    args = parser.parse_args(argv)
    if args.profile and (args.resume or args.evaluate):
        parser.error('续训和复评会自动恢复配置，请省略 --profile')
    profile = PROFILES[args.profile or 'standard']
    for key, value in profile.items():
        if getattr(args, key) is None:
            setattr(args, key, value)
    return args


def settings(args, previous=None):
    config = {'algorithm': 'double-dqn'}
    for k, default in DEFAULTS.items():
        val = getattr(args, k)
        if previous is not None:
            if val is not None and val != previous[k]:
                raise ValueError(f'恢复时不能更换 {k}')
            val = previous[k]
        config[k] = default if val is None else val
    if (args.epochs < 1 or not 0 <= config['seed'] < 2**32 or
            not 0 <= config['gamma'] <= 1 or not 0 < config['lr'] <= 1 or
            not 1 <= len(config['hidden']) <= 3 or any(not 1 <= n <= 256 for n in config['hidden'])):
        raise ValueError('请检查总轮数、随机种子、折扣、学习率与隐藏层')
    for k in ['episodes', 'eval_episodes', 'collect', 'batch', 'target_every', 'updates', 'capacity']:
        if not 1 <= config[k] <= 10_000_000:
            raise ValueError(f'无效的正整数参数 {k}')
    if config['capacity'] < config['batch'] or config['collect'] > config['capacity']:
        raise ValueError('capacity 须至少等于 batch 和 collect')
    return config


def validate_layers(layers, hidden):
    widths = [len(NAMES), *hidden, 1]
    if len(layers) != len(widths)-1:
        raise ValueError('模型层数与配置不一致')
    for layer, src, dest in zip(layers, widths, widths[1:]):
        for k, shape in [('w', (src, dest)), ('b', (dest,))]:
            a = np.asarray(layer[k])
            if (a.shape != shape or a.dtype.kind not in 'iuf'
                    or not np.isfinite(a).all() or (np.abs(a) >= 10000).any()):
                raise ValueError('导出参数维度或数值无效')


class Replay:
    """Circular buffer of compact transitions. No feature or reward for a rejected choice."""
    def __init__(self, capacity):
        self.data = np.empty((capacity, 2*WIDTH + 2), np.int32)
        self.rewards = np.empty(capacity, np.float32)
        self.total = 0

    def __len__(self):
        return min(len(self.data), self.total)

    def add(self, states, actions, rewards, following, done):
        indices = (np.arange(len(states)) + self.total) % len(self.data)
        self.data[indices, :WIDTH] = states
        self.data[indices, WIDTH] = actions
        self.data[indices, WIDTH+1:-1] = following
        self.data[indices, -1] = done
        self.rewards[indices] = rewards
        self.total += len(states)

    def sample(self, n, rng):
        i = rng.integers(len(self), size=n)
        x = self.data[i]
        return x[:, :WIDTH], x[:, WIDTH], self.rewards[i], x[:, WIDTH+1:-1], x[:, -1].astype(bool)


def q_values(network, x):
    flat = x.reshape(-1, len(NAMES))
    y = export_scores(network, flat) if isinstance(network, list) else network.predict(flat)
    if not np.isfinite(y).all():
        raise ValueError('非有限 Q 值')
    return y.reshape(len(x), 5)


def pick(values, legal):
    return np.where(legal, values, -np.inf).argmax(1)


def copy_weights(online, target):
    for k, value in online.params.items():
        target.params[k][...] = value


def targets(bank, online, target, rewards, following, done, gamma):
    # Never bootstrap the last decision or a destroyed tower. The online
    # network selects a legal action; only the frozen target values it.
    y = rewards.copy()
    if gamma and (~done).any():
        x, legal = bank.observe(following[~done])
        a = pick(q_values(online, x), legal)
        y[~done] += gamma * target.predict(x[np.arange(len(a)), a])
    return y


def epoch_step(online, target, replay, bank, groups, cfg, epoch):
    rng = np.random.default_rng([cfg['seed'], epoch, 7])
    epsilon = max(.08, .85 * .90 ** (epoch-1))
    loss = count = 0
    start = replay.total
    for offset in range(0, cfg['episodes'], cfg['collect']):
        size = min(cfg['episodes']-offset, cfg['collect'])
        states, rows, incomes = bank.sample(groups, size, rng)
        for step in range(HORIZON):
            x, legal = bank.observe(states)
            greedy = pick(q_values(online, x), legal)
            explore = pick(rng.random(legal.shape), legal)
            actions = np.where(rng.random(len(states)) < epsilon, explore, greedy)
            j = min(step+1, HORIZON-1)
            nxt, rewards, done, _, _ = bank.advance(states, actions, rows[:, j], incomes[:, j])
            replay.add(states, actions, rewards, nxt, done)
            if len(replay) >= cfg['batch']:
                for _ in range(cfg['updates']):
                    s, a, r, next_s, end = replay.sample(cfg['batch'], rng)
                    y = targets(bank, online, target, r, next_s, end, cfg['gamma'])
                    batch = bank.observe(s)[0][np.arange(len(s)), a]
                    loss += online.update(batch, y)
                    count += 1
                    if online.step % cfg['target_every'] == 0:
                        copy_weights(online, target)
            if done.all():
                break
            states, rows, incomes = nxt[~done], rows[~done], incomes[~done]
    return dict(epoch=epoch, epsilon=epsilon, mse=loss/count if count else None,
                transitions=replay.total-start, updates=count, device=online.device)


def evaluate(bank, groups, cfg, policy, seed_tag):
    """Replay exactly the same hidden schedules for all strategies, even after early stops."""
    seed = cfg['seed']
    rng = np.random.default_rng([seed, seed_tag])
    random = np.random.default_rng([seed, seed_tag, 42])
    n = cfg['eval_episodes']
    totals = np.zeros(5, np.float64)
    for offset in range(0, n, 2048):
        size = min(2048, n-offset)
        state, rows, incomes = bank.sample(groups, size, rng)
        for step in range(HORIZON):
            if isinstance(policy, str):
                _, costs, damage, legal = bank.table(state)
                if policy == 'greedy':
                    immediate = utility(np.maximum(0, damage), costs, state[:, 1, None])
                    actions = pick(immediate, legal)
                elif policy == 'random':
                    actions = pick(random.random(legal.shape), legal)
                elif policy == 'pass':
                    actions = np.zeros(len(state), int)
                else:
                    raise ValueError(policy)
            else:
                x, legal = bank.observe(state)
                actions = pick(q_values(policy, x), legal)
            j = min(step+1, HORIZON-1)
            nxt, rewards, done, spent, lost = bank.advance(state, actions, rows[:, j], incomes[:, j])
            totals += [rewards.sum() * cfg['gamma'] ** step, lost.sum(), spent.sum(),
                       np.count_nonzero(done & (nxt[:, 1] > 0)), np.count_nonzero(done & (nxt[:, 1] == HP))]
            if done.all():
                break
            state, rows, incomes = nxt[~done], rows[~done], incomes[~done]
    return dict(zip(('meanReturn', 'meanDamage', 'meanCost', 'survivalRate', 'cleanRate'),
                    (totals/n).tolist()))


def test_scores(bank, groups, cfg, layers):
    return dict(episodes=cfg['eval_episodes'], **{
        k: evaluate(bank, groups, cfg, layers if k == 'model' else k, 202)
        for k in ('model', 'random', 'greedy', 'pass')})


def save_checkpoint(path, online, target, replay, meta):
    data = online.state_dict()
    data.update({'target_'+k: target._host(v) for k, v in target.params.items()})
    data.update(transitions=replay.data[:len(replay)], rewards=replay.rewards[:len(replay)],
                total=np.array(replay.total, np.int64),
                metadata=np.frombuffer(json.dumps(meta, allow_nan=False).encode(), np.uint8))
    atomic_write(path, lambda f: np.savez(f, **data))


def resume_state(path, online, target, replay, bank, groups):
    with np.load(path, allow_pickle=False) as f:
        online.load_state_dict({k: f[k] for k in online.state_dict()})
        target_state = target.state_dict()
        target_state.update({k: f['target_'+k] for k in target.params})
        target.load_state_dict(target_state)
        total = f['total'].item()
        transitions, rewards = f['transitions'], f['rewards']
        n = min(total, len(replay.data))
        if (type(total) is not int or total < 0 or transitions.shape != (n, replay.data.shape[1])
                or transitions.dtype != np.int32 or rewards.shape != (n,)
                or rewards.dtype != np.float32 or not np.isfinite(rewards).all()):
            raise ValueError('回放缓存损坏')
        # A malformed index must never allow negative indexing or a held-out
        # example to enter the optimizer after resume.
        allowed = np.isin(bank.attacks, bank.labels[groups])
        for start in range(0, n, 8192):
            chunk = transitions[start:start+8192]
            s, a, nxt = chunk[:, :WIDTH], chunk[:, WIDTH], chunk[:, WIDTH+1:-1]
            for batch in (s, nxt):
                if (np.any(batch[:, 0] < 0) or np.any(batch[:, 0] >= len(allowed))
                        or not allowed[batch[:, 0]].all()
                        or (np.sort(batch[:, 5:], axis=1) != np.arange(8)).any()
                        or (batch[:, 1:5] < 0).any()
                        or (batch[:, 1:5] > [HP, 10, HORIZON, 4]).any()):
                    raise ValueError('回放缓存含无效状态或跨组数据')
            expected, r, done, _, _ = bank.advance(s, a, nxt[:, 0], nxt[:, 4])
            if (not np.array_equal(expected, nxt) or not np.array_equal(done, chunk[:, -1])
                    or not np.array_equal(r.astype(np.float32), rewards[start:start+len(s)])):
                raise ValueError('回放中的转移或回报不一致')
        replay.total = total
        replay.data[:n] = transitions
        replay.rewards[:n] = rewards


def run(args):
    out = args.out
    bank_file, ckpt, portable = out/'bank.npz', out/'last.npz', out/'sequence-policy.json'
    if (args.resume or args.evaluate) and (args.deck or args.bank):
        raise ValueError('恢复或复评使用既有数据表与卡组')
    if args.evaluate:
        meta = json.loads(portable.read_text(encoding='utf8'))
    elif args.resume:
        with np.load(ckpt, allow_pickle=False) as data:
            meta = json.loads(data['metadata'].tobytes())
    else:
        if out.exists() and any(out.iterdir()):
            raise ValueError('输出目录非空，请用 --resume 或另选 --out')
        meta = None
    if meta is not None and (meta['format'] != FORMAT or meta['config']['algorithm'] != 'double-dqn'
                            or meta['featureNames'] != NAMES or meta['featureVersion'] != 'duel-v1'
                            or meta['horizon'] != HORIZON):
        raise ValueError('不支持的连续防守模型')
    cfg = settings(args, None if meta is None else meta['config'])
    if not args.evaluate:
        def network():
            return build(len(NAMES), cfg['hidden'], args.device, cfg['seed'], cfg['lr'])
        online = network()
        target = network()
        replay = Replay(cfg['capacity'])
    if meta is None:
        print('准备 Python 规则表，首次生成后会保存到 bank.npz', flush=True)
        bank = load_bank(args.bank) if args.bank else build_bank(args.deck or CLASSIC)
        if args.deck and check_deck(args.deck) != bank.deck:
            raise ValueError('卡组与 --bank 不匹配')
    else:
        bank = load_bank(bank_file)
        if bank.digest != meta['bankDigest'] or bank.deck != meta['deck']:
            raise ValueError('数据表与训练时不同')
    groups = bank.split(cfg['seed'])
    attacks = {k: bank.labels[v].tolist() for k, v in groups.items()}
    if meta is not None and meta['attacks'] != attacks:
        raise ValueError('进攻牌划分发生变化')
    if args.evaluate:
        validate_layers(meta['layers'], cfg['hidden'])
        result = test_scores(bank, groups['test'], cfg, meta['layers'])
        print(json.dumps(result, indent=2))
        return result
    if args.resume:
        validate_layers(meta['bestLayers'], cfg['hidden'])
        resume_state(ckpt, online, target, replay, bank, groups['train'])
        if args.epochs <= len(meta['history']):
            raise ValueError('续训需指定更大的目标总轮数')
    else:
        meta = dict(format=FORMAT, featureNames=NAMES, featureVersion='duel-v1', horizon=HORIZON,
                    deck=bank.deck, bankDigest=bank.digest, config=cfg, attacks=attacks,
                    history=[], bestValue=-100., bestEpoch=0)
        atomic_write(bank_file, lambda f: store_bank(bank, f))
    print(f"Double DQN / {online.device} · {len(bank.attacks)} rows · "
          f"{len(groups['train'])}/{len(groups['validation'])}/{len(groups['test'])} attack IDs", flush=True)
    for epoch in range(1+len(meta['history']), args.epochs+1):
        item = epoch_step(online, target, replay, bank, groups['train'], cfg, epoch)
        layers = compact_layers(online)
        value = evaluate(bank, groups['validation'], cfg, layers, 101)['meanReturn']
        if online.step == 0:
            raise ValueError('本轮经验不足以更新网络，请增加 --episodes 或降低 --batch')
        if value > meta['bestValue']:
            meta.update(bestEpoch=epoch, bestValue=value, bestLayers=layers)
        item['validationReturn'] = value
        meta['history'].append(item)
        save_checkpoint(ckpt, online, target, replay, meta)
        save_json(out/'history.json', meta['history'])
        print(f"Epoch {epoch:3d}/{args.epochs} · steps {item['transitions']} · "
              f"val {value:+.4f} · best {meta['bestEpoch']}", flush=True)
    policy = {k: v for k, v in meta.items() if k not in ['history', 'bestLayers']}
    policy.update(layers=meta['bestLayers'], epochs=len(meta['history']))
    scores = test_scores(bank, groups['test'], cfg, policy['layers'])
    policy['test'] = scores
    save_json(out/'sequence-metrics.json', scores)
    save_json(portable, policy)
    print(f"Test return {scores['model']['meanReturn']:+.4f} · export {portable}")
    return scores


if __name__ == '__main__':
    try:
        run(arguments())
    except (OSError, ValueError, RuntimeError, KeyError, IndexError, TypeError, FloatingPointError) as exc:
        sys.exit(f'连续防守训练未完成 · {exc}')
