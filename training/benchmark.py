"""Paired benchmark: identical examples and grouped splits, different feedback."""
import argparse
import csv
import json
from pathlib import Path
import subprocess
import sys
from .run import arguments, run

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
                             **{k: metrics[k] for k in METRICS}))
    with (folder/'summary.csv').open('w', encoding='utf-8', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)
    print('Summary:', folder/'summary.csv')


def main():
    p = argparse.ArgumentParser(description='在同一批情境上做配对比较')
    p.add_argument('--out',type=Path,default=Path('runs/benchmark'))
    p.add_argument('--device',choices=['cpu','auto','cuda'], default='cpu')
    p.add_argument('--seeds',type=int,nargs='+',default=[2026,2027,2028])
    p.add_argument('--contexts',type=int,default=12600)
    p.add_argument('--epochs',type=int,default=50)
    args=p.parse_args()
    if args.epochs<1 or args.contexts<10 or len(set(args.seeds))!=len(args.seeds):
        p.error('需要正轮次、至少 10 个情境和不重复的随机种子')
    if args.out.exists() and any(args.out.iterdir()):
        p.error('输出目录非空，请选择其他目录')
    data=args.out/'benchmark.jsonl'
    subprocess.run(['node',str(Path(__file__).with_name('build-data.js')),'--seed','2026',
                    '--contexts',str(args.contexts),'--out',str(data)],check=True)
    for seed in args.seeds:
        for name in METHODS:
            run(arguments(['--out',str(args.out/f'{name}-{seed}'),'--data',str(data),
                           '--algorithm',name,'--seed',str(seed),'--epochs',str(args.epochs),
                           '--device',args.device]))
    summarize(args.out, args.seeds)


if __name__ == '__main__':
    main()
