"""Compare fixed exports across nested datasets, separately on old and new hands.

Both policies face exactly the same held-out attack IDs. Intervals condition on
the fitted weights and split. Additional hands use the same attack identities
and do not constitute a second independent set of attack clusters.
"""
import argparse
import json
from pathlib import Path

from .run import atomic_write
from .experiment import export_scores, load_data
from .paired import bootstrap, predict, read_policy
import numpy as np


def nested_data(old_path, path):
    old, new = load_data(old_path), load_data(path)
    if len(old.attacks) >= len(new.attacks) or {**old.meta, 'contexts': len(new.attacks)} != new.meta:
        raise ValueError('新数据须增加情境数并保留原数据的种子、特征和其他设置')
    # Compare source rows too. The numeric loader drops card IDs and rounds features.
    with old_path.open('rb') as a, path.open('rb') as b:
        a.readline()
        b.readline()
        for i, row in enumerate(a, start=2):
            if row.rstrip(b'\r\n') != b.readline().rstrip(b'\r\n'):
                raise ValueError(f'新数据前缀与原数据不一致，第 {i} 行')
    return old, new


def compare(old_data, data, old_bandit, old_supervised, bandit, supervised, draws=5000, seed=2026):
    old, new = nested_data(old_data, data)
    old_u, new_u = old.utility, new.utility
    result = dict(format='defense-transfer-v1', difference='new-minus-old',
                  method='paired-attack-cluster-percentile', dataSeed=new.meta['seed'],
                  oldDigest=old.digest, newDigest=new.digest, policies={})
    split = None
    for method, before, after in [('bandit', old_bandit, bandit),
                                  ('supervised', old_supervised, supervised)]:
        # read_policy verifies each file against the digest and rederived partition
        # of its own dataset. Require one common assignment across all four files.
        previous, old_rows = read_policy(before, old)
        current, rows = read_policy(after, new)
        for model in (previous, current):
            if model['config']['algorithm'] != method:
                raise ValueError('模型算法与参数名不匹配')
            identity = (model['config']['seed'], model['attacks'])
            if split is None:
                split = identity
                result.update(trainingSeed=split[0], attacks=split[1])
            if identity != split:
                raise ValueError('所有模型须使用相同的划分种子及训练、验证和测试进攻牌')
        n = len(old_rows)
        extra = rows[n:]
        if (not np.array_equal(rows[:n], old_rows) or np.any(extra < len(old.attacks))
                or np.unique(new.attacks[extra]).tolist() != current['attacks']['test']):
            raise ValueError('新增情境须覆盖原来的全部留出进攻牌')
        # Check both stored evaluations before scoring the old network on new rows.
        original = predict(previous, old, old_rows, old_u)
        updated = predict(current, new, rows, new_u)
        transferred = []
        for start in range(0, len(extra), 2048):
            scores = export_scores(previous['layers'], new.x[extra[start:start + 2048]],
                                   previous['config'].get('head', 'reward'))
            if not np.isfinite(scores).all():
                raise ValueError('旧模型在新增情境上产生了无效分数')
            transferred.append(scores.argmax(axis=1))

        def report(indices, new_actions, old_actions):
            stats = bootstrap(new, indices, new_u, new_actions, old_actions, draws, seed)
            for metric in stats['metrics'].values():
                metric['new'] = metric.pop('left')
                metric['old'] = metric.pop('right')
            return stats

        result['policies'][method] = dict(
            oldBestEpoch=previous['bestEpoch'], newBestEpoch=current['bestEpoch'],
            prefix=report(old_rows, updated[:n], original),
            additional=report(extra, updated[n:], np.concatenate(transferred)))
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description='原始与新增留出情境上的新旧模型比较，差值为新减旧')
    for name in ('old-data', 'data', 'old-bandit', 'old-supervised', 'bandit', 'supervised', 'out'):
        parser.add_argument('--' + name, required=True, type=Path)
    parser.add_argument('--draws', type=int, default=5000)
    parser.add_argument('--seed', type=int, default=2026, help='配对重抽样种子')
    args = vars(parser.parse_args(argv))
    out = args.pop('out')
    if out.exists():
        parser.error('输出文件已存在，请更换 --out')
    try:
        payload = json.dumps(compare(**args), ensure_ascii=False, allow_nan=False, indent=2) + '\n'
        atomic_write(out, lambda f: f.write(payload.encode()))
    except (OSError, ValueError, KeyError, TypeError, IndexError, OverflowError, RecursionError) as exc:
        parser.error(f'未能完成新旧比较 · {exc}')
    print(out)


if __name__ == '__main__':
    main()
