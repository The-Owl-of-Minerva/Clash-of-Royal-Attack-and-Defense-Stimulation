"""Paired benchmark: identical examples and grouped splits, different feedback."""
import argparse
import csv
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
from .build_data import generate
from .run import PROFILES, arguments, run, save_json

METHODS = ('bandit', 'supervised')
METRICS = ('meanReward','regret','meanDamage','meanCost','optimalRate','zeroRate','cleanTradeRate')


def summarize(folder, seeds):
    rows = []
    for seed in seeds:
        pair = []
        for algorithm in METHODS:
            file = folder / f'{algorithm}-{seed}' / 'policy.json'
            model = json.loads(file.read_text(encoding='utf-8'))
            if model['config']['algorithm'] != algorithm or model['config']['seed'] != seed:
                raise ValueError('文件名与训练参数不一致')
            pair.append(model)
        first, second = pair
        if any(first[k] != second[k] for k in ('dataDigest','attacks','contexts','reward','featureNames')):
            raise ValueError('两份模型的数据或划分不同')
        for method in (*METHODS, 'random', 'pass', 'cheapest', 'oracle'):
            policy = second if method == 'supervised' else first
            report = policy['test']
            metrics = report['model' if method in METHODS else method]
            rows.append(dict(seed=seed, method=method, test_n=report['contexts'],
                             threatened_n=report['threatened'],
                             best_epoch=policy['bestEpoch'] if method in METHODS else '',
                             head=policy['config'].get('head', 'reward') if method in METHODS else '',
                             **{k: metrics[k] for k in METRICS}))
    with (folder/'summary.csv').open('w', encoding='utf-8', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)
    print('Summary:', folder/'summary.csv')


def select_heads(folder, seeds):
    """Select on validation reward only. Each candidate keeps its own resumable state."""
    rows = []
    for seed in seeds:
        for algorithm in METHODS:
            name = f'{algorithm}-{seed}'
            pair = []
            for head in ('reward', 'damage'):
                path = folder / head / name / 'policy.json'
                p = json.loads(path.read_text(encoding='utf-8'))
                if (p['config']['algorithm'] != algorithm or p['config']['seed'] != seed
                        or p['config'].get('head', 'reward') != head):
                    raise ValueError('候选模型与目录不匹配')
                pair.append(p)
            a, b = pair
            if (any(a[k] != b[k] for k in ('dataDigest', 'attacks', 'contexts', 'epochs',
                                            'reward', 'featureVersion', 'featureNames'))
                    or {k:v for k,v in a['config'].items() if k != 'head'}
                    != {k:v for k,v in b['config'].items() if k != 'head'}):
                raise ValueError('候选模型的训练配置、数据或划分不一致')
            winner = max(pair, key=lambda p: p['bestValue'])  # Prefer direct on an exact tie.
            selected = winner['config'].get('head', 'reward')
            save_json(folder / name / 'policy.json', winner)
            save_json(folder / name / 'source.json', {'dataPath': '../benchmark.jsonl'})
            for p in pair:
                head = p['config'].get('head', 'reward')
                rows.append(dict(seed=seed, method=algorithm, head=head, epochs=p['epochs'],
                                 best_epoch=p['bestEpoch'], validation_reward=p['bestValue'],
                                 selected=int(head == selected), **p['training']))
    with (folder/'selection.csv').open('w', encoding='utf-8', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


def _train(argv):
    run(arguments(argv))


def main(argv=None):
    p = argparse.ArgumentParser(description='配对比较。增强档为每种算法分别训练两种输出，按验证集选优')
    p.add_argument('--out', type=Path, default=Path('runs/benchmark'))
    p.add_argument('--device', choices=['cpu','auto','cuda'], default='cpu')
    p.add_argument('--seeds', type=int, nargs='+', default=[2026,2027,2028])
    p.add_argument('--profile', choices=PROFILES, default='standard')
    p.add_argument('--jobs', type=int, default=1, help='并行 CPU 训练任务数，默认依次完成')
    p.add_argument('--contexts', type=int)
    p.add_argument('--epochs', type=int)
    args = p.parse_args(argv)
    dual = args.profile != 'standard'
    if args.contexts is None:
        args.contexts = PROFILES[args.profile]['contexts'] if dual else 12600
    if args.epochs is None:
        args.epochs = PROFILES[args.profile]['epochs'] if dual else 50
    if (args.epochs < 1 or args.contexts < 10 or len(set(args.seeds)) != len(args.seeds)
            or any(not 0 <= seed < 2**32 for seed in args.seeds)):
        p.error('需要正轮次、至少 10 个情境和不重复的无符号 32 位随机种子')
    if args.jobs < 1 or (args.jobs > 1 and args.device != 'cpu'):
        p.error('--jobs 须为正整数，并行任务仅支持 --device cpu')
    if args.out.exists() and any(args.out.iterdir()):
        p.error('输出目录非空，请选择其他目录')
    data = args.out/'benchmark.jsonl'
    generate(data, args.contexts, 2026)
    jobs = []
    for head in (('reward', 'damage') if dual else ('reward',)):
        group = args.out / head if dual else args.out
        for seed in args.seeds:
            for name in METHODS:
                jobs.append(['--out', str(group/f'{name}-{seed}'), '--data', str(data),
                             '--algorithm', name, '--seed', str(seed), '--epochs', str(args.epochs),
                             '--profile', args.profile, '--head', head, '--device', args.device])
    if args.jobs == 1:
        for options in jobs:
            _train(options)
    else:
        with ProcessPoolExecutor(max_workers=min(args.jobs, len(jobs))) as workers:
            list(workers.map(_train, jobs))
    if dual:
        select_heads(args.out, args.seeds)
    summarize(args.out, args.seeds)


if __name__ == '__main__':
    main()
