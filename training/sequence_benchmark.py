"""Train several Double DQN splits against the same Python-generated rule table."""
import argparse
import csv
from io import StringIO
import json
from pathlib import Path

from . import sequence as q
from .run import atomic_write

FIELDS = ['meanReturn', 'meanDamage', 'meanCost', 'survivalRate', 'cleanRate']


def summary(folders):
    text = StringIO()
    w = csv.writer(text, lineterminator='\n')
    w.writerow(['seed', 'strategy', 'testEpisodes', 'bestEpoch', *FIELDS])
    reference = None
    seen = set()
    for folder in folders:
        m = json.loads((folder/'sequence-policy.json').read_text(encoding='utf8'))
        report, config = m['test'], m['config']
        seed = config['seed']
        shared = [m['bankDigest'], m['epochs'], {k: v for k, v in config.items() if k != 'seed'}]
        if reference is None:
            reference = shared
        if (m['format'] != q.FORMAT or seed in seen or shared != reference
                or report['episodes'] != config['eval_episodes']):
            raise ValueError('实验条件不一致或种子重复')
        seen.add(seed)
        for method in ['model', 'random', 'greedy', 'pass']:
            w.writerow([seed, method, report['episodes'], m['bestEpoch'] if method == 'model' else '',
                        *[report[method][k] for k in FIELDS]])
    return text.getvalue().encode('utf8')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, default=Path('runs/sequence-benchmark'))
    p.add_argument('--seeds', nargs='+', type=int, default=[2026, 2027, 2028])
    p.add_argument('--profile', choices=q.PROFILES, default='standard')
    p.add_argument('--epochs', type=int)
    p.add_argument('--episodes', type=int)
    p.add_argument('--eval-episodes', type=int, default=1800)
    p.add_argument('--device', choices=['auto', 'cpu', 'cuda'], default='cpu')
    p.add_argument('--deck', nargs=8)
    args = p.parse_args()
    profile = q.PROFILES[args.profile]
    if args.epochs is None:
        args.epochs = 40 if args.profile == 'standard' else profile['epochs']
    if args.episodes is None:
        args.episodes = profile.get('episodes', q.DEFAULTS['episodes'])
    if len(set(args.seeds)) != len(args.seeds) or any(not 0 <= n < 2**32 for n in args.seeds):
        p.error('请选择不重复的 32 位非负整数种子')
    if args.out.exists() and any(args.out.iterdir()):
        p.error('需要空输出目录')
    folders = []
    for seed in args.seeds:
        folder = args.out / f'series-{seed}'
        extra = ['--deck', *args.deck] if args.deck else []
        if folders:
            extra.extend(['--bank', str(folders[0]/'bank.npz')])
        q.run(q.arguments(['--profile', args.profile, '--out', str(folder),
                           '--device', args.device, '--seed', str(seed),
                           '--epochs', str(args.epochs), '--episodes', str(args.episodes),
                           '--eval-episodes', str(args.eval_episodes), *extra]))
        folders.append(folder)
    payload = summary(folders)
    atomic_write(args.out/'sequence.csv', lambda f: f.write(payload))
    print(args.out/'sequence.csv')


if __name__ == '__main__':
    main()
