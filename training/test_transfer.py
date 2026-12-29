"""A fixed pair that improves on the original hands and loses on new ones."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from training.experiment import FORMAT, REWARD, evaluate, load_data, partition
from training.transfer import compare, main, nested_data


class Transfer(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.paths = {}
        for prefix, size in [('old_', 20), ('', 60)]:
            path = self.folder / (prefix + 'data.jsonl')
            self.paths[prefix + 'data'] = path
            header = dict(format='defense-data-v1', version='duel-v1', contexts=size,
                          names=[f'f{i}' for i in range(60)], seed=100)
            lines = [json.dumps(header)]
            for i in range(size):
                actions = [dict(id=j or None, x=[j, i] + [0] * 58, cost=j,
                                damage=(4 - j) * 25 if i < 20 else j * 50)
                           for j in range(5)]
                lines.append(json.dumps(dict(a=f'card{i % 20}', attackCost=5, actions=actions)))
            path.write_text('\n'.join(lines), encoding='utf-8')
            for method in ('bandit', 'supervised'):
                self.model(prefix, method)

    def model(self, prefix, method, seed=2026):
        data = load_data(self.paths[prefix + 'data'])
        split = partition(data.attacks, seed)
        test = split['test']
        # ReLU passes the action index; a negative output weight always picks pass.
        layers = [dict(w=[[1]] + [[0]] * 59, b=[0]), dict(w=[[-1 if prefix else 1]], b=[0])]
        actions = np.full(len(test), 0 if prefix else 4)
        policy = dict(format=FORMAT, reward=REWARD, dataDigest=data.digest, dataSeed=100,
                      config=dict(algorithm=method, seed=seed, hidden=[1]), layers=layers,
                      bestEpoch=1, epochs=2, featureNames=data.meta['names'], featureVersion='duel-v1',
                      contexts={k: len(v) for k, v in split.items()},
                      attacks={k: np.unique(data.attacks[v]).tolist() for k, v in split.items()},
                      test=evaluate(data, test, data.utility, actions))
        path = self.folder / (prefix + method + '.json')
        path.write_text(json.dumps(policy), encoding='utf-8')
        self.paths[prefix + method] = path

    def test_exact_paired_differences_and_cli(self):
        out = self.folder / 'report.json'
        args = ['--out', str(out), '--draws', '100']
        for k, v in self.paths.items():
            args.extend(['--' + k.replace('_', '-'), str(v)])
        with redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            main(args)
            with self.assertRaises(SystemExit):
                main(args)
        result = json.loads(out.read_text(encoding='utf-8'))
        self.assertEqual(result, compare(**self.paths, draws=100))
        for policy in result['policies'].values():
            prefix, extra = policy['prefix'], policy['additional']
            self.assertEqual((prefix['contexts'], extra['contexts']), (3, 6))
            self.assertEqual(prefix['attacks'], extra['attacks'])
            self.assertEqual(prefix['metrics']['meanDamage']['old'], 100)
            self.assertEqual(prefix['metrics']['meanDamage']['new'], 0)
            self.assertEqual(prefix['metrics']['meanDamage']['interval95'], [-100, -100])
            self.assertEqual(extra['metrics']['meanDamage']['difference'], 200)
            self.assertEqual(extra['metrics']['meanDamage']['interval95'], [200, 200])
            self.assertIsNone(extra['metrics']['cleanTradeRate']['difference'])

    def test_input_integrity(self):
        with self.assertRaisesRegex(ValueError, '算法'):
            compare(**{**self.paths, 'bandit': self.paths['supervised']})
        with self.assertRaisesRegex(ValueError, '数据集'):
            compare(**{**self.paths, 'old_bandit': self.paths['bandit']})
        self.model('', 'supervised', seed=2027)
        with self.assertRaisesRegex(ValueError, '划分种子'):
            compare(**self.paths)
        source = self.paths['data']
        lines = source.read_text(encoding='utf-8').splitlines()
        source.write_text('\n'.join(lines[:-1]), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '不完整'):
            compare(**self.paths)
        # Alter an ID only; the tensor values and labels stay identical.
        lines[1] = lines[1].replace('"id": 1', '"id": 9')
        source.write_text('\n'.join(lines), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '前缀'):
            nested_data(self.paths['old_data'], source)
