"""Feedback isolation, replay accounting, learning rate and resume checks."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import numpy as np

from training.experiment import learning_rate, train_epoch
from training.run import arguments, configure, restore, run


class ProfileTests(unittest.TestCase):
    def test_profiles_with_overrides_and_legacy_resume(self):
        args = arguments(['--profile', 'intensive', '--batch', '24'])
        cfg = configure(args, None)
        self.assertEqual((args.epochs, cfg['batch'], cfg['replay']), (150, 24, 0.25))
        self.assertEqual(cfg['hidden'], [96, 64, 32])
        self.assertEqual(arguments(['--profile', 'marathon']).epochs, 300)
        standard = configure(arguments([]), None)
        legacy = {k: standard[k] for k in ('algorithm', 'seed', 'lr', 'batch', 'hidden')}
        self.assertEqual(standard, configure(arguments(['--resume']), {'config': legacy}))
        with self.assertRaises(ValueError):
            configure(arguments(['--resume', '--replay', '0.4']), {'config': legacy})
        for opts in [['--replay', 'nan'], ['--replay', '-0.1'], ['--replay', '1.1'],
                     ['--decay-epochs', '1']]:
            with self.assertRaises(ValueError):
                configure(arguments(opts), None)

    def test_schedule_has_fixed_horizon(self):
        cfg = configure(arguments(['--profile', 'intensive', '--decay-epochs', '5']), None)
        rates = [learning_rate(cfg, i) for i in range(1, 8)]
        self.assertAlmostEqual(rates[0], cfg['lr'])
        self.assertAlmostEqual(rates[2], 0.55 * cfg['lr'])
        self.assertAlmostEqual(rates[4], 0.1 * cfg['lr'])
        self.assertEqual(rates[4:], [rates[4]] * 3)
        self.assertEqual(learning_rate(dict(cfg, schedule='constant'), 17), cfg['lr'])

    def test_replay_has_exact_quota_and_uses_only_observed_rewards(self):
        class Tracker:
            def __init__(self):
                self.batches = []

            def predict(self, x):
                return np.zeros(len(x), dtype=np.float32)

            def update(self, x, y, *, return_errors=False):
                self.batches.append(x[:, 0].astype(int).tolist())
                np.testing.assert_array_equal(x[:, 0] + 1, y)
                return (0.0, np.abs(y)) if return_errors else 0.0

        x = np.arange(25 * 5, dtype=np.float32).reshape(25, 5, 1)
        u = x[:, :, 0] + 1
        rows = np.arange(2, 21)
        for method, k in [('bandit', 1), ('supervised', 5)]:
            model = Tracker()
            cfg = dict(algorithm=method, batch=6, seed=32, replay=0.25)
            log = train_epoch(model, x, u, rows, cfg, 1)
            self.assertEqual(log['observations'], 19 * k)
            self.assertEqual(log['replayedLabels'], 4 * k)
            self.assertEqual(log['replayedContexts'], 4)
            # Floor differences produce 1, 2, 1, 0 extra hands for batch sizes 6, 6, 6, 1.
            *base, replay = model.batches
            self.assertEqual(sorted(i // 5 for b in base for i in b[::k]), rows.tolist())
            expected = []
            for ids, n in zip(base, [1, 2, 1, 0]):
                hands = np.array(ids).reshape(-1, k)
                expected.extend(hands[np.argsort(-hands[:, -1])[:n]].ravel().tolist())
            self.assertEqual(replay, expected)
            if method == 'bandit':
                # Poison every unchosen reward, including rewards in validation and test.
                masked = np.full_like(u, np.nan)
                for ids in base:
                    masked.flat[ids] = u.flat[ids]
                repeat = Tracker()
                self.assertEqual(train_epoch(repeat, x, masked, rows, cfg, 1), log)
                self.assertEqual(model.batches, repeat.batches)

    def test_full_replay_and_cpu_resume_both_methods(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            def start(folder, *opts):
                run(arguments(['--out', str(folder), '--device', 'cpu', *opts]))
            for method in ('bandit', 'supervised'):
                full = Path(tmp) / method
                split = Path(tmp) / (method + '-resumed')
                opts = ['--algorithm', method, '--profile', 'intensive', '--replay', '1',
                        '--hidden', '12', '8', '--batch', '7', '--decay-epochs', '4']
                start(full, *opts, '--epochs', '4', '--contexts', '63')
                start(split, *opts, '--epochs', '2', '--data', str(full / 'data.jsonl'))
                start(split, '--resume', '--epochs', '4')
                a, weights = restore(full / 'last.npz')
                b, resumed = restore(split / 'last.npz')
                self.assertEqual(a['history'], b['history'])
                for key in weights:
                    np.testing.assert_array_equal(weights[key], resumed[key])
                policy = json.loads((split / 'policy.json').read_text(encoding='utf-8'))
                self.assertEqual(policy['training']['observedLabels'],
                                 policy['training']['replayedLabels'])
                self.assertEqual(policy['training']['updates'], 4 * 2 * 7)
                self.assertEqual(policy['training']['updates'], int(weights['step']))
                self.assertEqual(policy['bestValue'], max(i['validationReward'] for i in a['history']))

    def test_damage_head_uses_public_cost_once_and_bounds_predictions(self):
        from training.experiment import action_values, export_scores, policy_format
        x = np.zeros((1, 3, 60), np.float32)
        x[0, :, 0] = [2, -2, 0.7]
        x[0, :, 15] = [0.3, 0.1, 0]
        layers = [dict(w=[[1.0]] + [[0.0]] * 59, b=[0.0])]
        np.testing.assert_allclose(export_scores(layers, x, 'damage'), [[0.91, -1.03, 0.7]])
        np.testing.assert_allclose(action_values(x[..., 0], x, 'damage'), [[0.91, -1.03, 0.7]])
        np.testing.assert_allclose(export_scores(layers, x), [[2, -2, 0.7]])
        self.assertNotEqual(policy_format({}), policy_format({'head': 'damage'}))
        with self.assertRaises(ValueError):
            policy_format({'head': 'bogus'})

    def test_selection_ignores_test_scores_and_keeps_both_candidates(self):
        from training.benchmark import main, select_heads
        from training.paired import compare
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            folder = Path(tmp)
            main(['--profile', 'intensive', '--epochs', '1', '--contexts', '63',
                  '--seeds', '17', '--out', str(folder)])
            def path(head):
                return folder / head / 'bandit-17' / 'policy.json'
            compare(path('damage'), path('reward'), folder / 'benchmark.jsonl', draws=20)
            for head, val, test in [('reward', 0.2, 0.9), ('damage', 0.3, 0.1)]:
                p = json.loads(path(head).read_text(encoding='utf-8'))
                p['bestValue'] = val
                p['test']['model']['meanReward'] = test
                path(head).write_text(json.dumps(p), encoding='utf-8')
            select_heads(folder, [17])
            selected = json.loads(path('').read_text(encoding='utf-8'))
            self.assertEqual(selected['config']['head'], 'damage')
            self.assertTrue(path('reward').exists())
            p['config']['lr'] = 0.2
            path('damage').write_text(json.dumps(p), encoding='utf-8')
            with self.assertRaises(ValueError):
                select_heads(folder, [17])
