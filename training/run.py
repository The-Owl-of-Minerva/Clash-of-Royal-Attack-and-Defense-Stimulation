"""Train, resume, or evaluate the offline single-decision coach."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import NamedTemporaryFile

# Small dense matrices can be slower if BLAS starts a thread per core.
for key in ('OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'OMP_NUM_THREADS'):
    os.environ.setdefault(key, '1')

import numpy as np
from .network import build
from .experiment import (FORMAT, REWARD, compact_layers, evaluate, export_scores,
                         load_data, partition, scores, train_epoch)

DEFAULTS = dict(algorithm='bandit', seed=2026, batch=128, hidden=[64, 32], lr=0.002)
HERE = Path(__file__).resolve().parent


def arguments(argv=None):
    p = argparse.ArgumentParser(description='训练单防选牌策略，默认 CPU 或自动选用 CUDA')
    p.add_argument('--out', type=Path, default=Path('runs/local'), help='独立输出目录')
    p.add_argument('--data', type=Path, help='用已有 JSONL，省略则调用 Node.js 生成')
    p.add_argument('--contexts', type=int, help='生成情境数，默认 6000')
    p.add_argument('--algorithm', choices=['bandit','supervised'])
    p.add_argument('--device', choices=['cpu','cuda','auto'], default='auto')
    p.add_argument('--seed', type=int)
    p.add_argument('--epochs', type=int, default=40, help='总轮次，续训时填目标总数')
    p.add_argument('--hidden', type=int, nargs='+', help='1 至 3 层，默认 64 32')
    p.add_argument('--batch', type=int, help='每批情境数，默认 128')
    p.add_argument('--lr', type=float)
    mode=p.add_mutually_exclusive_group()
    mode.add_argument('--resume', action='store_true', help='从输出目录的 last.npz 恢复')
    mode.add_argument('--evaluate', action='store_true', help='只复评该目录中导出的 policy.json')
    args = p.parse_args(argv)
    if args.contexts is not None and (args.contexts < 10 or args.data or args.resume or args.evaluate):
        p.error('--contexts 只用于新建数据集，且至少为 10')
    if args.epochs < 1:
        p.error('--epochs 必须为正数')
    return args


def atomic_write(path, writer):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        temp = Path(f.name)
        try:
            writer(f)
            f.flush()
        except BaseException:
            f.close()
            temp.unlink(missing_ok=True)
            raise
    temp.replace(path)


def save_json(path, obj):
    raw = json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()
    atomic_write(path, lambda f: f.write(raw+b'\n'))


def checkpoint(path, model, meta):
    # JSON metadata plus numeric arrays; checkpoints contain no pickled objects.
    metadata = np.frombuffer(json.dumps(meta, allow_nan=False).encode(), dtype=np.uint8)
    arrays = model.state_dict()
    atomic_write(path, lambda f: np.savez_compressed(f, metadata=metadata, **arrays))


def restore(path):
    with np.load(path, allow_pickle=False) as z:
        meta = json.loads(z['metadata'].tobytes())
        if meta.get('format') != FORMAT or meta.get('reward') != REWARD:
            raise ValueError('断点版本不匹配')
        return meta, {key: z[key] for key in z.files if key != 'metadata'}


def configure(args, meta):
    settings = {}
    for name, default in DEFAULTS.items():
        value = getattr(args, name)
        if meta:
            default = meta['config'][name]
            if value is not None and value != default:
                raise ValueError(f'续训或复评必须保留原参数 --{name}')
        settings[name] = value if value is not None else default
    if (not 0 <= settings['seed'] < 2**32 or settings['batch'] <= 0
            or not 0 < settings['lr'] <= 1 or not 1 <= len(settings['hidden']) <= 3
            or not all(1 <= n <= 256 for n in settings['hidden'])):
        raise ValueError('检查 seed、batch、学习率或隐藏层（最多 3 层，每层至多 256 个单元）')
    return settings


def data_file(args, meta, config):
    if args.data:
        return args.data
    if meta:
        if args.evaluate and (args.out/'source.json').exists():
            return args.out / json.loads((args.out/'source.json').read_text(encoding='utf-8'))['dataPath']
        return args.out / meta['dataPath']
    path = args.out / 'data.jsonl'
    n = args.contexts or 6000
    print(f'生成 {n} 个情境。规则计算使用 CPU。', flush=True)
    command=['node', str(HERE/'build-data.js'), '--contexts', str(n), '--seed', str(config['seed'])]
    atomic_write(path, lambda f: subprocess.run(command, stdout=f, check=True))
    return path


def test_report(policy, data, test):
    if policy['featureNames'] != data.meta['names'] or policy['featureVersion'] != data.meta['version']:
        raise ValueError('特征不匹配')
    actions=[]
    # Use exported weights on CPU even when the optimizer ran on CUDA.
    for start in range(0, len(test), 2048):
        pred = export_scores(policy['layers'], data.x[test[start:start+2048]])
        if pred.shape != (len(test[start:start+2048]), 5) or not np.isfinite(pred).all():
            raise ValueError('导出网络维度或权重异常')
        actions.append(pred.argmax(axis=1))
    return evaluate(data, test, data.utility, np.concatenate(actions))


def run(args):
    out = args.out
    latest, portable = out/'last.npz', out/'policy.json'
    meta, arrays = None, None
    if args.resume:
        meta, arrays = restore(latest)
    elif args.evaluate:
        meta = json.loads(portable.read_text(encoding='utf-8'))
        if meta['format'] != FORMAT or meta['reward'] != REWARD:
            raise ValueError('不兼容的模型')
    elif out.exists() and any(out.iterdir()):
        raise ValueError('输出目录非空，请换 --out 目录或用 --resume 续训')
    config = configure(args, meta)
    if not args.evaluate:
        model = build(60, config['hidden'], args.device, config['seed'], config['lr'])
    path = data_file(args, meta, config)
    data = load_data(path)
    if meta and meta['dataDigest'] != data.digest:
        raise ValueError('数据集与原始训练不一致，已停止')
    sets = partition(data.attacks, config['seed'])
    train, val, test = (sets[k] for k in ('train','validation','test'))
    if args.evaluate:
        report = test_report(meta, data, test)
        print(json.dumps(report, indent=2))
        return report
    if meta:
        model.load_state_dict(arrays)
        if args.epochs <= len(meta['history']):
            raise ValueError('--epochs 需要大于已完成轮次')
    else:
        meta = dict(format=FORMAT, reward=REWARD, config=config, dataDigest=data.digest,
                    dataSeed=data.meta['seed'], history=[], bestEpoch=0, bestValue=-100.0)
    meta['dataPath'] = os.path.relpath(path.resolve(), out.resolve()) if path.resolve().drive == out.resolve().drive else str(path.resolve())
    save_json(out/'source.json', {'dataPath': meta['dataPath']})
    u = data.utility
    print(f"{config['algorithm']} / {model.device} · train {len(train)}, validation {len(val)}, test {len(test)}", flush=True)
    for epoch in range(len(meta['history'])+1, args.epochs+1):
        result = train_epoch(model, data.x, u, train, config, epoch)
        picks = scores(model, data.x[val]).argmax(axis=1)
        value = float(u[val, picks].mean(dtype=np.float64))
        result.update(validationReward=value, device=model.device)
        meta['history'].append(result)
        if value > meta['bestValue']:
            meta.update(bestEpoch=epoch, bestValue=value, bestLayers=compact_layers(model))
        checkpoint(latest, model, meta)
        save_json(out/'history.json', meta['history'])
        print(f"epoch {epoch:3d}/{args.epochs}  mse {result['mse']:.5f}  val {value:+.5f}  best {meta['bestEpoch']}", flush=True)
    policy = {k: meta[k] for k in ('format','reward','config','dataDigest','dataSeed','dataPath','bestEpoch','bestValue')}
    policy.update(featureNames=data.meta['names'], featureVersion=data.meta['version'],
                  layers=meta['bestLayers'], epochs=len(meta['history']),
                  contexts={k: len(v) for k,v in sets.items()},
                  attacks={k: np.unique(data.attacks[v]).tolist() for k,v in sets.items()})
    report = test_report(policy, data, test)
    policy['test'] = report
    # No machine-specific absolute paths in the downloadable browser model.
    policy['dataPath'] = 'data.jsonl'
    save_json(portable, policy)
    save_json(out/'metrics.json', report)
    print(f"留出集平均回报 {report['model']['meanReward']:+.4f}，随机 {report['random']['meanReward']:+.4f}，"
          f"规则上限 {report['oracle']['meanReward']:+.4f}。已导出 {portable}")
    return report


if __name__ == '__main__':
    try:
        run(arguments())
    except (OSError, ValueError, KeyError, RuntimeError, FloatingPointError, subprocess.CalledProcessError) as error:
        sys.exit(f'训练未完成 · {error}')
