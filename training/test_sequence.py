"""Regression tests for the standalone CPU trainer, including RL state carried between epochs."""
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest

import numpy as np

from training import sequence as q
from training.waves import Bank, CLASSIC, HP, NAMES, check_deck, load_bank, store_bank


def mini_bank():
    attacks = ['Knight', 'Giant', 'Hog Rider', 'Musketeer', 'Valkyrie', 'Bats',
               'Balloon', 'Mini P.E.K.K.A', 'Minions', 'Wizard', 'Guards', 'Skeletons']
    n = len(attacks)
    features = np.random.default_rng(22).random((n, 9, 60), dtype=np.float32)
    damage = np.tile([900, 224, 314, 0, -1, 518, 0, 423, 60], (n, 1)).astype(np.int32)
    return Bank(CLASSIC, np.array(attacks), np.zeros(n, np.int32), damage, features)


class FourWaves(unittest.TestCase):
    def setUp(self):
        self.bank = mini_bank()
        self.state = np.array([[0, HP, 3, 0, 4, *range(8)]], np.int32)

    def play(self, action):
        return self.bank.advance(self.state, np.array([action]), np.array([4]), np.array([2]))

    def test_training_profiles_preserve_overrides_and_resume(self):
        args = q.arguments(['--profile', 'intensive'])
        cfg = q.settings(args)
        self.assertEqual(args.epochs * cfg['episodes'], 491520)
        self.assertEqual((cfg['collect'], cfg['batch'], cfg['capacity']), (256, 512, 65536))
        self.assertEqual(cfg['hidden'], [64, 32])
        self.assertEqual(q.settings(q.arguments(['--resume', '--epochs', '180']), cfg), cfg)
        short = q.arguments(['--profile', 'marathon', '--epochs', '2', '--episodes', '16'])
        self.assertEqual((short.epochs, q.settings(short)['episodes']), (2, 16))
        self.assertEqual(q.settings(q.arguments([]))['hidden'], [48, 24])

    def test_budget_eligibility_pass_and_cycle(self):
        x, legal = self.bank.observe(self.state)
        self.assertEqual(x.shape, (1, 5, len(NAMES)))
        self.assertEqual(legal.tolist(), [[True, False, False, True, False]])
        np.testing.assert_allclose(x[0, 3, 60:], [1, .3, 1, .4, 0, 0, 15/40, .2,
                                                  1, 1, 1, 1, 0, 0, 0, 0])
        for bad in [-1, 1, 2, 4, 5]:
            with self.assertRaises(ValueError):
                self.play(bad)
        result, reward, done, spent, lost = self.play(3)
        self.assertEqual(result.tolist(), [[4, HP, 4, 1, 2, 0, 1, 4, 3, 5, 6, 7, 2]])
        self.assertAlmostEqual(reward.item(), .91)
        self.assertFalse(done.item())
        self.assertEqual((spent.item(), lost.item()), (3, 0))
        self.state[0, 2] = 10
        with self.assertRaises(ValueError):
            self.play(4)  # Enough elixir, but the action is unsupported.
        passed = self.play(0)[0]
        self.assertEqual(passed[0, 2], 10)
        self.assertEqual(passed[0, 1], HP-900)
        np.testing.assert_array_equal(passed[0, 5:], self.state[0, 5:])

    def test_terminal_state_caps_damage_no_refill_or_bootstrap(self):
        self.state[0, 1] = 250
        after, reward, done, _, lost = self.play(0)
        self.assertEqual(after[0, 1:3].tolist(), [0, 3])
        self.assertTrue(done.item())
        self.assertEqual(lost.item(), 250)
        self.assertAlmostEqual(reward.item(), -1 - np.sqrt(250/HP))
        np.testing.assert_array_equal(q.targets(None, None, None, reward, after, done, .95), reward)
        self.state[0, 1:5] = [HP, 5, 3, 0]
        after, _, done, _, _ = self.play(3)
        self.assertTrue(done.item())
        self.assertEqual(after[0, 2], 2)
        self.state = after
        with self.assertRaises(ValueError):
            self.play(0)

    def test_masked_double_dqn_choice_uses_online_values_only_for_selection(self):
        online = SimpleNamespace(predict=lambda x: np.array([1, 20, 30, 2, 40]))
        seen = []
        def predict(x):
            seen.extend(x)
            return np.array([3.5])
        values = q.targets(self.bank, online, SimpleNamespace(predict=predict),
                           np.array([.3, -.2]), np.vstack([self.state, self.state]),
                           np.array([False, True]), .9)
        np.testing.assert_allclose(values, [.3+.9*3.5, -.2])
        np.testing.assert_array_equal(seen[0], self.bank.observe(self.state)[0][0, 3])

    def test_attack_disjointness_and_no_future_or_reward_features(self):
        sets = self.bank.split(875)
        self.assertEqual(sum(len(v) for v in sets.values()), len(set(np.concatenate(list(sets.values())))))
        for groups in sets.values():
            state, rows, income = self.bank.sample(groups, 50, np.random.default_rng(55))
            self.assertTrue(set(self.bank.attacks[rows].flat).issubset(set(self.bank.labels[groups])))
            self.assertTrue((income[:, -1] == 0).all())
            x, mask = self.bank.observe(state)
            self.bank.damage[self.bank.damage > 0] = 42
            rows[:, 1:] = -1
            x2, mask2 = self.bank.observe(state)
            np.testing.assert_array_equal(x, x2)
            np.testing.assert_array_equal(mask, mask2)
        for invalid in [CLASSIC[:-1], ['Mirror', *CLASSIC[1:]], [CLASSIC[1]]*8]:
            with self.assertRaises(ValueError):
                check_deck(invalid)

    def test_cpu_checkpoint_restores_replay_target_and_optimizer_without_node(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            path = root/'small.npz'
            with path.open('wb') as f:
                store_bank(self.bank, f)
            self.assertEqual(load_bank(path).digest, self.bank.digest)
            def cli(out, *args, ok=True):
                r = subprocess.run([sys.executable, '-m', 'training.sequence', '--out', str(out),
                                    '--device', 'cpu', *args], capture_output=True, encoding='utf8',
                                   env=dict(os.environ, PATH='', OPENBLAS_NUM_THREADS='1', PYTHONIOENCODING='utf8'),
                                   cwd=Path(__file__).resolve().parents[1], timeout=60)
                self.assertEqual(r.returncode == 0, ok, r.stderr)
                return r.stdout
            args = ['--bank', str(path), '--seed', '12', '--batch', '16', '--collect', '8',
                    '--episodes', '35', '--capacity', '53', '--eval-episodes', '64',
                    '--target-every', '3', '--hidden', '12', '8']
            a, b = root/'a', root/'b'
            cli(a, '--epochs', '4', *args)
            cli(b, '--epochs', '2', *args)
            cli(b, '--epochs', '4', ok=False)
            cli(b, '--resume', '--epochs', '2', ok=False)
            cli(b, '--resume', '--epochs', '4', '--gamma', '0.5', ok=False)
            cli(b, '--resume', '--epochs', '4')
            for name in ['history.json', 'sequence-policy.json', 'sequence-metrics.json']:
                self.assertEqual((a/name).read_bytes(), (b/name).read_bytes())
            with np.load(a/'last.npz', allow_pickle=False) as u, np.load(b/'last.npz', allow_pickle=False) as v:
                for key in u.files:
                    np.testing.assert_array_equal(u[key], v[key])
            policy = json.loads((a/'sequence-policy.json').read_text())
            self.assertEqual(json.loads(cli(a, '--evaluate')), policy['test'])
            self.assertNotIn('transitions', policy)
            self.assertEqual(policy['bestValue'], max(e['validationReturn'] for e in
                             json.loads((a/'history.json').read_text())))
            self.assertGreater(policy['test']['model']['meanReturn'], -20)


if __name__ == '__main__':
    unittest.main()
