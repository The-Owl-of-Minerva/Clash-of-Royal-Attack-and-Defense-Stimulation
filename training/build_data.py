"""Generate the single-action JSONL dataset entirely in Python.

Rows are streamed in the same seeded order and compact wire format as the
original offline trainer. The seed determines a prefix independent of length.
"""
import argparse
from decimal import Decimal
import json
import math
from pathlib import Path
import re
import sys

from . import duel, features


def _validate(contexts, seed):
    if type(contexts) is not int or not 1 <= contexts <= 2**53 - 1:
        raise ValueError('contexts 必须是 1 至 2^53−1 的整数')
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError('seed 必须是 0 至 2^32−1 的整数')


class _Sampler:
    """Mulberry32, followed by a descending Fisher–Yates shuffle."""
    def __init__(self, seed):
        self.seed = seed

    def pick(self, n):
        mask = 0xffffffff
        self.seed = (self.seed + 0x6D2B79F5) & mask
        t = self.seed
        t = ((t ^ (t >> 15)) * (t | 1)) & mask
        t ^= (t + (t ^ (t >> 7)) * (t | 61)) & mask
        return ((t ^ (t >> 14)) * n) >> 32

    def shuffle(self, items):
        values = list(items)
        for i in range(len(values) - 1, 0, -1):
            j = self.pick(i + 1)
            values[i], values[j] = values[j], values[i]
        return values


def _usable(result):
    return result['time'] is not None and result['status'] in ('clear', 'leak')


def _attacks():
    pool = []
    for card in duel.CARDS:
        attack = card['id']
        eligible = []
        for towers in (0, 1, 2):
            base = duel.calculate(attack, None, towers=towers)
            if _usable(base):
                last = min(40, math.floor(base['time'] * 10 + 1e-8))
                # Relative sampling weights 1:6:1 for no, single and double support.
                eligible.extend([(base['damage'], towers, last)] * (6 if towers == 1 else 1))
        if eligible:
            pool.append((attack, eligible))
    if not pool:
        raise ValueError('没有可用进攻情境')
    return pool


def _number(x):
    # ECMAScript serializes integral values (including -0.0) without ".0".
    return int(x) if isinstance(x, float) and x.is_integer() else x


def records(contexts: int, seed: int):
    """Yield a header, then one row per context with pass and four legal actions."""
    _validate(contexts, seed)
    yield dict(format='defense-data-v1', seed=seed, contexts=contexts,
               version=features.version, names=features.names)
    rng = _Sampler(seed)
    pool = _attacks()
    defenders = [c['id'] for c in duel.CARDS if type(c['cost']) is int]
    seen = set()
    order = []
    for _ in range(contexts):
        if not order:
            order = rng.shuffle(pool)
        attack, eligible = order.pop()
        for _ in range(100):
            base_damage, towers, last = eligible[rng.pick(len(eligible))]
            delay = _number(rng.pick(last + 1) / 10)
            pull = rng.pick(4) != 0
            conditions = dict(delay=delay, towers=towers, pull=pull)
            chosen = [(None, base_damage, 0)]
            for defense in rng.shuffle(defenders):
                # Filter on completeness and activation only, never on reward.
                if duel.definitely_partial(attack, defense):
                    continue
                result = duel.calculate(attack, defense, **conditions)
                if not _usable(result) or result['effectiveDelay'] is None:
                    continue
                chosen.append((defense, result['damage'], duel.BY_ID[defense]['cost']))
                if len(chosen) == 5:
                    break
            if len(chosen) < 5:
                continue
            hand = tuple(sorted(c[0] for c in chosen[1:]))
            key = (attack, delay, towers, pull, hand)
            if key in seen:
                continue
            seen.add(key)
            actions = []
            for defense, damage, cost in chosen:
                vector = features.encode(attack, defense, **conditions)
                if len(vector) != len(features.names) or not all(map(math.isfinite, vector)):
                    raise ValueError(f'特征向量无效 {attack} / {defense}')
                actions.append(dict(id=defense, x=list(map(_number, vector)),
                                    damage=_number(damage), cost=cost))
            yield dict(a=attack, attackCost=duel.BY_ID[attack]['cost'], **conditions, actions=actions)
            break
        else:
            raise ValueError(f'无法抽到新的有效手牌 {attack}')


def _compact(row):
    # Match JSON.stringify's small-number formatting, so that existing policy
    # digests can be reproduced from scratch without a JavaScript runtime.
    text = json.dumps(row, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    if 'e-0' in text:
        text = re.sub(r'\d+(?:\.\d+)?e-0[56]\b', lambda m: format(Decimal(m[0]), 'f'), text)
        text = re.sub(r'e-0([789])\b', r'e-\1', text)
    return (text + '\n').encode('utf-8')


def _write(stream, contexts, seed):
    for row in records(contexts, seed):
        stream.write(_compact(row))


def generate(path: Path, contexts: int, seed: int):
    """Create a new dataset exclusively, removing partial output on failure."""
    _validate(contexts, seed)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    file = path.open('xb')
    try:
        with file:
            _write(file, contexts, seed)
    except BaseException:
        path.unlink(missing_ok=True)
        raise


def main(argv=None):
    parser = argparse.ArgumentParser(description='使用 Python 生成单防选牌情境。')
    parser.add_argument('--contexts', type=int, default=6000)
    parser.add_argument('--seed', type=int, default=2026)
    parser.add_argument('--out', help='新 JSONL 文件路径。省略时写到标准输出。')
    args = parser.parse_args(argv)
    try:
        if args.out is None:
            _write(sys.stdout.buffer, args.contexts, args.seed)
        elif not args.out.strip():
            parser.error('输出文件名不能为空')
        else:
            generate(Path(args.out), args.contexts, args.seed)
    except FileExistsError:
        parser.error('输出文件已存在，请更换 --out 路径')
    except (OSError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
