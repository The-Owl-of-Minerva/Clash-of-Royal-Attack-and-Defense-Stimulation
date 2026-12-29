"""Regression tests for the attack-level paired bootstrap and policy pairing."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from training.experiment import Dataset
from training.paired import METRICS, bootstrap, compare, main
from training.run import arguments, run


class PairedBootstrap(unittest.TestCase):
    def sample(self, threats=(100, 100, 0, 300)):
        # Two attack IDs with unequal sizes. Policy L always chooses action 1
        # and R always chooses action 2. Only the first three actions matter.
        damage = np.array([[0, 0, 100, 1, 1], [0, 0, 100, 1, 1],
                           [0, 0, 100, 1, 1], [0, 300, 0, 1, 1]])
        damage[:, 0] = threats
        data = Dataset({}, '', np.array(['a', 'a', 'a', 'b']), np.full(4, 4),
                       np.empty((4, 5, 0)), damage, np.tile([0, 2, 3, 1, 1], (4, 1)))
        return data, np.arange(4), data.utility, np.ones(4, int), np.full(4, 2)

    def test_paired_rows_pooled_within_resampled_groups(self):
        args = self.sample()
        result = bootstrap(*args, 1000, 72)
        self.assertEqual(result, bootstrap(*args, 1000, 72))
        m = result['metrics']
        self.assertEqual(result['attacks'], ['a', 'b'])
        self.assertEqual(result['threatened'], 3)
        self.assertEqual(m['meanDamage']['difference'], 0)  # (-100 * 3 + 300) / 4
        self.assertEqual(m['meanDamage']['interval95'], [-100, 300])
        self.assertEqual(m['meanCost']['interval95'], [-1, -1])
        self.assertEqual(m['zeroRate']['difference'], 0.5)
        self.assertAlmostEqual(m['cleanTradeRate']['difference'], 1 / 3)
        self.assertEqual(m['cleanTradeRate']['interval95'], [-1, 1])
        # If both policies are identical, *every* replicate difference must be zero.
        equal = bootstrap(*args[:4], args[3], 1000, 72)['metrics']
        for key in METRICS:
            self.assertEqual(equal[key]['interval95'], [0, 0])
            self.assertEqual(equal[key]['validDraws'], 1000)

    def test_empty_and_sparse_threatened_groups(self):
        m = bootstrap(*self.sample([0, 0, 0, 300]), 500, 71)['metrics']
        self.assertEqual(m['zeroRate']['validDraws'], 500)
        trade = m['cleanTradeRate']
        self.assertTrue(0 < trade['validDraws'] < 500)
        self.assertEqual(trade['supportingAttacks'], 1)
        self.assertEqual(trade['difference'], -1)
        self.assertIsNone(trade['interval95'])
        none = bootstrap(*self.sample([0] * 4), 500, 71)['metrics']['cleanTradeRate']
        self.assertEqual(none['validDraws'], 0)
        for key in ('left', 'right', 'difference', 'interval95'):
            self.assertIsNone(none[key])

    def test_single_cluster_and_invalid_draw_counts(self):
        args = self.sample()
        for draws in (0, -1, 100001):
            with self.assertRaises(ValueError):
                bootstrap(*args, draws, 1)
        args[0].attacks[:] = 'a'
        with self.assertRaisesRegex(ValueError, '至少需要两种'):
            bootstrap(*args, 100, 1)


class PairFiles(unittest.TestCase):
    def test_cli_and_mismatches(self):
        with TemporaryDirectory() as folder, redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            base = Path(folder)
            source = base / 'toy.jsonl'
            header = dict(format='defense-data-v1', version='duel-v1', contexts=20,
                          names=[f'feature{i}' for i in range(60)], seed=51)
            lines = [json.dumps(header)]
            for i in range(20):
                actions = [dict(id=j or None, cost=j, x=[float(j)] * 60, damage=40 - 10 * j)
                           for j in range(5)]
                lines.append(json.dumps(dict(a=f'card{i}', attackCost=4, actions=actions)))
            source.write_text('\n'.join(lines), encoding='utf-8')

            def export(name, algo, seed):
                out = base / name
                run(arguments(['--out', str(out), '--data', str(source),
                               '--device', 'cpu', '--algorithm', algo, '--seed', str(seed),
                               '--epochs', '1', '--hidden', '4']))
                return out / 'policy.json'

            lhs = export('model-a', 'bandit', 20)
            rhs = export('model-b', 'supervised', 20)
            other = export('model-c', 'supervised', 21)
            target = base / 'paired.json'
            argv = ['--left', str(lhs), '--right', str(rhs), '--data', str(source),
                    '--out', str(target), '--draws', '100', '--seed', '3']
            main(argv)
            report = target.read_text(encoding='utf-8')
            self.assertNotIn(folder, report)
            self.assertEqual(json.loads(report), compare(lhs, rhs, source, 100, 3))
            with self.assertRaises(SystemExit):
                main(argv)
            self.assertEqual(target.read_text(encoding='utf-8'), report)
            with self.assertRaisesRegex(ValueError, '划分完全相同'):
                compare(lhs, other, source)

            original = rhs.read_text(encoding='utf-8')
            for keys, bad in [
                (['attacks', 'test'], ['wrong-card']),
                (['contexts', 'train'], 1234),
                (['layers', -1, 'b'], [0, 1]),
                (['layers', 0, 'w', 0, 1], float('nan')),
                (['test', 'model', 'zeroRate'], 2),
                (['featureNames', 0], 'bogus'),
                (['dataDigest'], '0' * 64),
            ]:
                policy = leaf = json.loads(original)
                for key in keys[:-1]:
                    leaf = leaf[key]
                leaf[keys[-1]] = bad
                rhs.write_text(json.dumps(policy), encoding='utf-8')
                with self.assertRaises(ValueError, msg=str(keys)):
                    compare(lhs, rhs, source)
            rhs.write_text(original, encoding='utf-8')
            source.write_text('\n'.join(lines) + '\n', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, '数据集'):
                compare(lhs, rhs, source)
