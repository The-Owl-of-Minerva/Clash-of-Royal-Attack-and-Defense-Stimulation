"""Grouped decision data, reward, bandit feedback and held-out evaluation."""
from dataclasses import dataclass
from pathlib import Path
import hashlib
import json

import numpy as np

FORMAT = "defense-policy-v1"
REWARD = "clear-sqrt-cost-v1"
DAMAGE_FORMAT = "defense-policy-v2"


def policy_format(config):
    # Older readers must not silently treat a damage prediction as net reward.
    head = config.get('head', 'reward')
    if head not in ('reward', 'damage'):
        raise ValueError('未知的模型输出')
    return DAMAGE_FORMAT if head == 'damage' else FORMAT


def cost_penalty(states):
    # duel-v1: defense_cost = C/10, known before choosing the action.
    return 0.03 * np.rint(10 * states[..., 15])


def action_values(raw, states, head):
    if head == 'reward':
        return raw
    if head != 'damage':
        raise ValueError('未知的模型输出')
    return np.clip(raw, -1, 1) - cost_penalty(states.astype(raw.dtype, copy=False))


@dataclass
class Dataset:
    meta: dict
    digest: str
    attacks: np.ndarray
    attack_cost: np.ndarray
    x: np.ndarray
    damage: np.ndarray
    costs: np.ndarray

    @property
    def utility(self):
        return reward(self.damage, self.costs)


def reward(damage, costs):
    """All clean outcomes beat any leak. Use cheaper cards among clean outcomes."""
    return (np.where(damage == 0, 1.0, -np.sqrt(damage / 3052.0)) - 0.03 * costs).astype(np.float32)


def load_data(path):
    # Preallocate only after checking the header against the file size.
    path = Path(path)
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        line = stream.readline()
        digest.update(line)
        meta = json.loads(line)
        n, width = meta['contexts'], len(meta['names'])
        if (meta['format'] != 'defense-data-v1' or meta['version'] != 'duel-v1'
                or width != 60 or type(n) is not int or not 1 <= n <= path.stat().st_size // width):
            raise ValueError("不兼容的数据头，请用配套的 python -m training.build_data 生成数据")
        x = np.empty((n, 5, width), np.float32)
        damage = np.empty((n, 5), np.int32)
        costs = np.empty((n, 5), np.int16)
        attack_cost = np.empty(n, np.int16)
        attacks = []
        for i, line in enumerate(stream):
            if i >= n:
                raise ValueError("额外的情境行")
            digest.update(line)
            row = json.loads(line)
            actions = row['actions']
            if (len(actions) != 5 or actions[0]['id'] is not None or actions[0]['cost'] != 0
                    or len({a['id'] for a in actions}) != 5 or type(row['attackCost']) is not int
                    or not 1 <= row['attackCost'] <= 10):
                raise ValueError(f"第 {i+2} 行手牌或费用无效")
            attacks.append(row['a'])
            attack_cost[i] = row['attackCost']
            for j, a in enumerate(actions):
                if (len(a['x']) != width or type(a['damage']) is not int or not 0 <= a['damage'] <= 3052
                        or type(a['cost']) is not int or not int(j != 0) <= a['cost'] <= 10):
                    raise ValueError(f"第 {i+2} 行特征或标签超出范围")
                x[i, j], damage[i, j], costs[i, j] = a['x'], a['damage'], a['cost']
        if len(attacks) != n or not np.isfinite(x).all():
            raise ValueError("数据不完整或包含无效数值")
    return Dataset(meta, digest.hexdigest(), np.asarray(attacks), attack_cost, x, damage, costs)


def partition(attacks, seed):
    # Never split two nearby timings or alternative hands for one attack across sets.
    ids = np.unique(attacks)
    if len(ids) < 10:
        raise ValueError("至少需要 10 种不同的进攻牌，请增加 --contexts")
    np.random.default_rng(seed).shuffle(ids)
    count = max(1, round(len(ids) * 0.15))
    parts = {'train': ids[2 * count:], 'validation': ids[count:2 * count], 'test': ids[:count]}
    return {name: np.flatnonzero(np.isin(attacks, subset)) for name, subset in parts.items()}


def scores(model, states):
    flat = states.reshape(-1, states.shape[-1])
    pred = np.concatenate([model.predict(flat[k:k+16384]) for k in range(0, len(flat), 16384)])
    if not np.isfinite(pred).all():
        raise FloatingPointError("训练出现非有限值，请减小学习率")
    return pred.reshape(states.shape[:2])


def learning_rate(config, epoch):
    """Use a fixed horizon so that resuming never changes an earlier epoch."""
    lr = config['lr']
    if config.get('schedule', 'constant') == 'cosine':
        t = min(1.0, (epoch - 1) / (config['decay_epochs'] - 1))
        lr *= 0.1 + 0.45 * (1 + np.cos(np.pi * t))
    return float(lr)


def train_epoch(model, x, u, rows, config, epoch):
    # Interleave a full sweep over the hands with updates on high-error observations.
    # Never re-query actions during replay: targets are copied from observed labels.
    rng = np.random.default_rng([config['seed'], epoch])
    order = rng.permutation(rows)
    bandit = config['algorithm'] == 'bandit'
    epsilon = max(0.12, 0.85 * 0.91 ** (epoch - 1)) if bandit else 0.0
    batch = min(config['batch'], len(rows))
    fraction = config.get('replay', 0.0)
    head = config.get('head', 'reward')
    k = 1 if bandit else x.shape[1]
    total = observations = 0
    if fraction:
        # Collect one full replay minibatch at a time, not an epoch of features.
        replay_x = np.empty((batch, k, x.shape[-1]), x.dtype)
        replay_y = np.empty((batch, k), u.dtype)
        buffered = replayed = 0
        replay_loss = 0.0
    for start in range(0, len(order), batch):
        indices = order[start:start + batch]
        if bandit:
            hand = x[indices]
            q = scores(model, hand)
            values = action_values(q, hand, head)
            actions = np.where(rng.random(len(indices)) < epsilon,
                               rng.integers(0, q.shape[1], len(indices)), values.argmax(axis=1))
            features, targets = x[indices, actions], u[indices, actions]
        else:
            features = x[indices].reshape(-1, x.shape[-1])
            targets = u[indices].reshape(-1)
        if head == 'damage':
            # Add back only the known cost of each observed action.
            targets = targets + cost_penalty(features)
        if fraction and not bandit:
            loss, errors = model.update(features, targets, return_errors=True)
            difficulty = errors.reshape(-1, k).max(axis=1)
        else:
            if fraction:
                difficulty = np.abs(q[np.arange(len(indices)), actions] - targets)
            loss = model.update(features, targets)
        total += loss * len(targets)
        observations += len(targets)
        if not fraction:
            continue
        # Cumulative quotas avoid rounding drift even for a partial last batch.
        end = start + len(indices)
        count = int(fraction * end) - int(fraction * start)
        hard = np.argsort(-difficulty, kind='stable')[:count]
        offset = 0
        while offset < count:
            take = min(count - offset, batch - buffered)
            chosen = hard[offset:offset+take]
            replay_x[buffered:buffered+take] = features.reshape(-1, k, x.shape[-1])[chosen]
            replay_y[buffered:buffered+take] = targets.reshape(-1, k)[chosen]
            buffered += take
            offset += take
            if buffered == batch:
                replay_loss += model.update(replay_x.reshape(-1, x.shape[-1]), replay_y.ravel()) * buffered
                replayed += buffered
                buffered = 0
    log = dict(epoch=epoch, epsilon=epsilon, mse=total / observations, observations=observations)
    if fraction:
        if buffered:
            replay_loss += model.update(replay_x[:buffered].reshape(-1, x.shape[-1]),
                                        replay_y[:buffered].ravel()) * buffered
            replayed += buffered
        log.update(replayedContexts=replayed, replayedLabels=replayed * k,
                   replayMse=replay_loss / replayed if replayed else None)
    return log


def evaluate(data, rows, utilities, policy_actions):
    """Scores use exactly the same test hands. The random baseline is an exact expectation."""
    dmg, costs, u = data.damage[rows], data.costs[rows], utilities[rows]
    targets = u.max(axis=1)
    threatened = dmg[:, 0] > 0
    n = len(rows)

    def metrics(actions):
        def average(values, mask=None):
            values = values.astype(np.float64)
            v = values.mean(axis=1) if actions is None else values[np.arange(n), actions]
            if mask is not None:
                v = v[mask]
            return float(v.mean()) if len(v) else None

        value = average(u)
        return {
            'meanReward': value, 'regret': max(0.0, float(targets.astype(np.float64).mean()) - value),
            'meanDamage': average(dmg), 'meanCost': average(costs),
            'optimalRate': average(np.abs(u - targets[:, None]) < 1e-6),
            'zeroRate': average(dmg == 0),
            'cleanTradeRate': average((dmg == 0) & (costs < data.attack_cost[rows, None])
                                      & (costs > 0), threatened)
        }

    return {'contexts': n, 'threatened': int(threatened.sum()),
            'model': metrics(policy_actions), 'random': metrics(None),
            'pass': metrics(np.zeros(n, dtype=int)),
            'cheapest': metrics(1 + costs[:, 1:].argmin(axis=1)),
            'oracle': metrics(u.argmax(axis=1))}


def export_scores(layers, states, head="reward"):
    """Match JS double-precision inference on the portable, rounded JSON weights."""
    z = states.astype(np.float64)
    for i, layer in enumerate(layers):
        z = z @ np.asarray(layer['w']) + np.asarray(layer['b'])
        if i < len(layers) - 1:
            np.maximum(z, 0, out=z)
    return action_values(z[..., 0], states, head)


def compact_layers(model):
    return [{k: np.asarray(v).round(7).tolist() for k, v in layer.items()}
            for layer in model.export_layers()]
