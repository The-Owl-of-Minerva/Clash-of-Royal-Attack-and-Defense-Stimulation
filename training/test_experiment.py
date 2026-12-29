"""Regression tests for the learning protocol, exported policy and CPU CLI."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import numpy as np

from training.experiment import (
    Dataset, evaluate, export_scores, load_data, partition, reward, train_epoch,
)
from training.run import restore


class LearningProtocol(unittest.TestCase):
    def test_groups_are_exhaustive_disjoint_and_invariant_to_row_order(self):
        ids = np.repeat([f"attack{i}" for i in range(20)], np.arange(1, 21))
        split = partition(ids, 17)
        self.assertEqual(set(split), {"train", "validation", "test"})
        np.testing.assert_array_equal(
            np.sort(np.concatenate(list(split.values()))), np.arange(len(ids)))
        groups = {k: set(ids[v]) for k, v in split.items()}
        self.assertEqual([len(groups[k]) for k in ("train", "validation", "test")], [14, 3, 3])
        self.assertEqual(len(set.union(*groups.values())), sum(map(len, groups.values())))
        reverse = ids[::-1]
        self.assertEqual(groups, {k: set(reverse[v]) for k, v in partition(reverse, 17).items()})
        with self.assertRaises(ValueError):
            partition(np.repeat(np.arange(9), 100), 17)

    def test_unselected_rewards_do_not_reach_bandit_updates(self):
        class Recorder:
            def __init__(self):
                self.seen = []

            def predict(self, x):
                return x[:, 1]

            def update(self, x, y):
                self.seen.extend(zip(x[:, 0].astype(int).tolist(), y.tolist()))
                return float(np.mean(y))

        # Distinct IDs make it possible to check the exact samples the learner saw.
        ids = np.arange(19 * 5).reshape(19, 5)
        x = np.stack([ids, ids % 5], axis=-1).astype(np.float32)
        utility = ids.astype(np.float32) + 0.125
        train = np.arange(2, 18)
        config = {"algorithm": "bandit", "seed": 2026, "batch": 6}
        bandit = Recorder()
        log = train_epoch(bandit, x, utility, train, config, 2)
        self.assertEqual(log["observations"], len(train))
        self.assertGreater(log["epsilon"], 0)
        self.assertEqual(sorted(i // 5 for i, _ in bandit.seen), train.tolist())
        masked = np.full_like(utility, np.nan)
        for i, u in bandit.seen:
            self.assertEqual(u, i + 0.125)
            masked.flat[i] = u
        replay = Recorder()
        self.assertEqual(train_epoch(replay, x, masked, train, config, 2), log)
        self.assertEqual(replay.seen, bandit.seen)

        full = Recorder()
        log = train_epoch(full, x, utility, train, dict(config, algorithm="supervised"), 2)
        self.assertEqual(log["observations"], 5 * len(train))
        self.assertEqual(log["epsilon"], 0)
        self.assertEqual(sorted(full.seen), [(i, i + 0.125) for i in ids[train].flat])

    def test_rewards_ties_and_clean_trades_only_when_tower_is_threatened(self):
        # The selected plays earn +1, waste 2 on a free clear, break even and cost 1.
        damage = np.array([[317, 0, 0, 0, 0], [0, 0, 125, 5, 0],
                           [300, 0, 240, 0, 0], [200, 0, 88, 0, 100]])
        costs = np.array([[0, 3, 4, 3, 6], [0, 2, 2, 5, 3],
                          [0, 4, 2, 6, 5], [0, 5, 3, 5, 1]])
        data = Dataset({}, "", np.arange(4), np.full(4, 4), np.empty((4, 5, 0)), damage, costs)
        u = data.utility
        self.assertGreater(u[0, 1], u[0, 2])
        self.assertAlmostEqual(u[0, 1], 0.91)
        worst_clear, best_leak = reward(np.array([0, 1]), np.array([10, 0]))
        self.assertGreater(worst_clear, best_leak)
        report = evaluate(data, np.arange(4), u, np.array([3, 1, 1, 1]))
        self.assertEqual(report["threatened"], 3)
        self.assertEqual(report["model"]["meanDamage"], 0)
        self.assertEqual(report["model"]["zeroRate"], 1)
        self.assertEqual(report["model"]["meanCost"], 3.5)
        self.assertAlmostEqual(report["model"]["cleanTradeRate"], 1 / 3)
        self.assertEqual(report["model"]["optimalRate"], 0.75)  # Includes a tied action.
        self.assertAlmostEqual(report["model"]["regret"], 0.06 / 4)
        self.assertEqual(report["oracle"]["regret"], 0)
        self.assertAlmostEqual(report["random"]["cleanTradeRate"], 2 / 15)
        self.assertAlmostEqual(report["random"]["meanDamage"], float(damage.mean()))
        self.assertEqual(report["pass"]["meanCost"], 0)
        self.assertEqual(report["cheapest"]["meanCost"], 2)
        free = evaluate(data, np.array([1]), u, np.array([0]))
        self.assertEqual(free["threatened"], 0)
        self.assertIsNone(free["model"]["cleanTradeRate"])
        self.assertIsNone(free["random"]["cleanTradeRate"])


class TrainingCLI(unittest.TestCase):
    def cli(self, out, *args, success=True):
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8",
                   OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1", OMP_NUM_THREADS="1")
        result = subprocess.run(
            [sys.executable, "-m", "training.run", "--device", "cpu", "--out", str(out), *args],
            cwd=Path(__file__).resolve().parents[1], env=env, capture_output=True,
            encoding="utf-8", timeout=90)
        self.assertEqual(result.returncode == 0, success, result.stdout + result.stderr)
        return result

    def test_resume_matches_continuous_and_export_uses_held_out_groups(self):
        with tempfile.TemporaryDirectory() as directory:
            first, split = Path(directory) / "first", Path(directory) / "split"
            settings = ("--algorithm", "bandit", "--seed", "72", "--contexts", "30",
                        "--hidden", "12", "8", "--batch", "4", "--lr", "0.003")
            self.cli(first, "--epochs", "4", *settings)
            self.cli(split, "--epochs", "2", *settings)
            earlier = (split / "last.npz").read_bytes()
            for bad in [("--epochs", "4"), ("--resume", "--epochs", "2"),
                        ("--resume", "--epochs", "4", "--seed", "73")]:
                self.cli(split, *bad, success=False)
                self.assertEqual((split / "last.npz").read_bytes(), earlier)
            self.cli(split, "--resume", "--epochs", "4")
            meta, arrays = restore(first / "last.npz")
            resumed, restored = restore(split / "last.npz")
            self.assertEqual(meta["history"], resumed["history"])
            self.assertEqual(meta["bestEpoch"], resumed["bestEpoch"])
            self.assertEqual(meta["bestValue"], max(x["validationReward"] for x in meta["history"]))
            self.assertEqual(arrays.keys(), restored.keys())
            for k in arrays:
                np.testing.assert_array_equal(arrays[k], restored[k])
            policy = json.loads((split / "policy.json").read_text(encoding="utf-8"))
            self.assertEqual(policy["layers"], resumed["bestLayers"])
            self.assertEqual(policy["epochs"], 4)
            data = load_data(split / "data.jsonl")
            sets = partition(data.attacks, 72)
            for name, rows in sets.items():
                self.assertEqual(policy["contexts"][name], len(rows))
                self.assertEqual(set(policy["attacks"][name]), set(data.attacks[rows]))
            for epoch in resumed["history"]:
                self.assertEqual(epoch["observations"], len(sets["train"]))
            test = sets["test"]
            selected = export_scores(policy["layers"], data.x[test]).argmax(axis=1)
            expected = evaluate(data, test, data.utility, selected)
            self.assertEqual(policy["test"], expected)
            self.assertEqual(json.loads((split / "metrics.json").read_text(encoding="utf-8")), expected)
            # Evaluation uses only the portable network and matching input data.
            (split / "last.npz").unlink()
            self.assertEqual(json.loads(self.cli(split, "--evaluate").stdout), expected)
            path = split / "data.jsonl"
            path.write_bytes(path.read_bytes().replace(b"\n", b" \n", 1))
            mismatch = self.cli(split, "--evaluate", success=False)
            self.assertIn("数据集", mismatch.stderr)
