"""Paired percentile bootstrap for two fixed policy exports on a shared holdout.

Run python -m training.paired --left a/policy.json --right b/policy.json
--data benchmark.jsonl --out paired.json [--draws 5000 --seed 2026].
All differences are left minus right. Resample G attack IDs with replacement
from the G held-out IDs, retaining all rows for each sampled ID. The two policies
use the same draws. Each replicate divides differences in totals by the sampled
row count (threatened rows only for cleanTradeRate). Skip zero denominators for
that metric only. An interval is null if fewer than two attack IDs support a
metric. Intervals are the empirical 2.5 and 97.5 percentiles. These exploratory
intervals condition on fitted weights and the split, and do not measure
uncertainty across training runs or real matches.
"""
import argparse
import json
from pathlib import Path

from .run import atomic_write
from .experiment import policy_format, REWARD, evaluate, export_scores, load_data, partition
import numpy as np

METRICS = ('meanDamage', 'meanCost', 'zeroRate', 'cleanTradeRate', 'meanReward')


def read_policy(path, data):
    """Verify metadata, declared split and numeric layer shapes before scoring."""
    if path.stat().st_size > 5 * 1024 * 1024:
        raise ValueError('模型文件超过 5 MiB')
    p = json.loads(path.read_text(encoding='utf-8'))
    if (p['format'] != policy_format(p['config']) or p['reward'] != REWARD
            or p['featureNames'] != data.meta['names'] or p['featureVersion'] != data.meta['version']):
        raise ValueError('模型、奖励或特征版本不一致')
    if p['dataDigest'] != data.digest or p['dataSeed'] != data.meta['seed']:
        raise ValueError('数据集与模型不匹配')
    cfg = p['config']
    if (cfg['algorithm'] not in ('bandit', 'supervised')
            or type(cfg['seed']) is not int or not 0 <= cfg['seed'] < 2**32
            or type(p['bestEpoch']) is not int or type(p['epochs']) is not int
            or not 1 <= p['bestEpoch'] <= p['epochs']):
        raise ValueError('算法、种子或轮次无效')
    split = partition(data.attacks, cfg['seed'])
    if (p['attacks'] != {k: np.unique(data.attacks[v]).tolist() for k, v in split.items()}
            or p['contexts'] != {k: len(v) for k, v in split.items()}):
        raise ValueError('模型记录的进攻牌划分与数据不符')
    hidden = cfg['hidden']
    if (not 1 <= len(hidden) <= 3 or not all(type(n) is int and 1 <= n <= 256 for n in hidden)
            or len(p['layers']) != len(hidden) + 1):
        raise ValueError('网络结构无效')
    width = len(p['featureNames'])
    for layer, size in zip(p['layers'], [*hidden, 1]):
        for key, shape in [('w', (width, size)), ('b', (size,))]:
            array = np.asarray(layer[key])
            if (array.shape != shape or array.dtype.kind not in 'iuf'
                    or not np.isfinite(array).all() or (np.abs(array) >= 10000).any()):
                raise ValueError('网络参数无效')
        width = size
    return p, split['test']


def predict(p, data, rows, utility):
    actions = []
    for start in range(0, len(rows), 2048):
        scores = export_scores(p['layers'], data.x[rows[start:start + 2048]], p['config'].get('head', 'reward'))
        if not np.isfinite(scores).all():
            raise ValueError('模型分数无效')
        actions.append(scores.argmax(axis=1))
    picks = np.concatenate(actions)
    if evaluate(data, rows, utility, picks) != p['test']:
        raise ValueError('实测指标与模型内的评估记录不符')
    return picks


def bootstrap(data, rows, utility, left, right, draws, seed):
    """Reuse experiment.evaluate at both the full-sample and cluster level."""
    if not 1 <= draws <= 100000 or not 0 <= seed < 2**32:
        raise ValueError('draws 须在 1 到 100000 之间，seed 须为无符号 32 位整数')
    groups, ids = np.unique(data.attacks[rows], return_inverse=True)
    g = len(groups)
    if g < 2:
        raise ValueError('至少需要两种留出的进攻牌')
    counts = np.random.default_rng(seed).multinomial(g, np.full(g, 1 / g), size=draws)

    def pair(index):
        return [evaluate(data, rows[index], utility, picks[index]) for picks in (left, right)]

    a, b = pair(slice(None))
    blocks = [pair(ids == i) for i in range(g)]
    metrics = {}
    for key in METRICS:
        denominator = 'threatened' if key == 'cleanTradeRate' else 'contexts'
        n = np.array([x[denominator] for x, _ in blocks])
        # Pool totals, not group means. Group sizes and numbers at risk can vary.
        totals = np.array([(x['model'][key] - y['model'][key]) * x[denominator]
                           if x[denominator] else 0.0 for x, y in blocks])
        sampled = counts @ n
        valid = sampled > 0
        delta = (counts[valid] @ totals) / sampled[valid]
        l, r = a['model'][key], b['model'][key]
        support = int(np.count_nonzero(n))
        metrics[key] = {
            'left': l, 'right': r, 'difference': l - r if support else None,
            'interval95': np.quantile(delta, [0.025, 0.975]).tolist()
            if len(delta) and support >= 2 else None,
            'validDraws': len(delta), 'supportingAttacks': support,
        }
    return dict(attacks=groups.tolist(), contexts=len(rows), threatened=a['threatened'],
                draws=draws, seed=seed, metrics=metrics)


def compare(left, right, data, draws=5000, seed=2026):
    dataset = load_data(data)
    a, rows = read_policy(left, dataset)
    b, _ = read_policy(right, dataset)
    if a['attacks'] != b['attacks']:
        raise ValueError('配对比较要求训练、验证与测试进攻牌划分完全相同')
    u = dataset.utility
    picks = [predict(p, dataset, rows, u) for p in (a, b)]
    result = bootstrap(dataset, rows, u, *picks, draws, seed)

    def label(p):
        return dict(algorithm=p['config']['algorithm'], trainingSeed=p['config']['seed'],
                    bestEpoch=p['bestEpoch'])

    return dict(format='defense-paired-v1', difference='left-minus-right',
                method='paired-attack-cluster-percentile', dataDigest=dataset.digest,
                left=label(a), right=label(b), **result)


def main(argv=None):
    parser = argparse.ArgumentParser(description='按留出进攻牌配对重抽样，报告左减右的差值与 95% 区间')
    for key in ('left', 'right', 'data', 'out'):
        parser.add_argument('--' + key, type=Path, required=True)
    parser.add_argument('--draws', type=int, default=5000)
    parser.add_argument('--seed', type=int, default=2026)
    args = parser.parse_args(argv)
    if args.out.exists():
        parser.error('输出文件已存在，请更换 --out')
    try:
        result = compare(args.left, args.right, args.data, args.draws, args.seed)
        payload = json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2) + '\n'
        atomic_write(args.out, lambda f: f.write(payload.encode()))
    except (OSError, ValueError, KeyError, TypeError, IndexError, OverflowError, RecursionError) as e:
        parser.error(f'未能完成配对分析 · {e}')
    print(args.out)


if __name__ == '__main__':
    main()
