"""Python-only compatibility checks for feature encoding and seeded JSONL."""
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from training import build_data, duel, features


class FeatureEncoding(unittest.TestCase):
    def test_all_pairs_are_finite_bounded_and_static(self):
        self.assertEqual(len(features.names), 60)
        self.assertEqual(len(set(features.names)), 60)
        with patch.object(duel, 'calculate', side_effect=AssertionError('outcome leakage')):
            for attack in duel.BY_ID:
                for defense in [None, *duel.BY_ID]:
                    x = features.encode(attack, defense, delay=4, towers=2)
                    self.assertEqual(len(x), 60)
                    self.assertTrue(all(math.isfinite(v) and abs(v) <= 1 for v in x))

    def test_pull_and_no_play_semantics(self):
        def feature(a, d, key, **opts):
            return features.encode(a, d, **opts)[features.names.index(key)]
        self.assertEqual(feature('Hog Rider', 'Cannon', 'can_block', delay=2.8), 1)
        self.assertEqual(feature('Hog Rider', 'Cannon', 'can_block', delay=2.9), 0)
        self.assertEqual(feature('Balloon', 'Cannon', 'can_strike'), 0)
        self.assertEqual(feature('Balloon', 'Musketeer', 'can_strike'), 1)
        self.assertEqual(feature('Balloon', 'The Log', 'can_burst'), 0)
        self.assertEqual(feature('Balloon', 'Zap', 'can_burst'), 1)
        self.assertEqual(features.encode('Knight', None),
                         features.encode('Knight', None, delay=3.9, pull=False))
        for options in [dict(delay=float('nan')), dict(delay=-1), dict(towers=3), dict(pull=1)]:
            with self.assertRaises(ValueError):
                features.encode('Hog Rider', None, **options)
        with self.assertRaises(ValueError):
            features.encode('invalid', 'Cannon')


class BuildData(unittest.TestCase):
    def test_legacy_byte_compatibility(self):
        # Golden digests from v0.6 (one full shuffle of the 63 attack IDs, plus
        # a separate seed). The server test needs no runtime outside Python.
        for n, seed, digest in [
            (63, 2026, 'c7ae92b45602cfb0e756350040740126f15e38c8d64d7c199e8178a5766847aa'),
            (7, 0, '247e03e5c1cfc53265b105be11af95abe14e1218c482b5e04f1b65439c05e84d'),
        ]:
            with TemporaryDirectory() as directory:
                path = Path(directory) / 'nested' / 'rows.jsonl'
                build_data.generate(path, n, seed)
                self.assertEqual(sha256(path.read_bytes()).hexdigest(), digest)
                with self.assertRaises(FileExistsError):
                    build_data.generate(path, 1, 456)
                self.assertEqual(sha256(path.read_bytes()).hexdigest(), digest)

    def test_streaming_rows_are_unique_and_prefix_stable(self):
        header, *rows = build_data.records(126, 2026)
        self.assertEqual(len(rows), 126)
        self.assertEqual(len({r['a'] for r in rows}), 63)
        self.assertEqual(header['names'], features.names)
        self.assertEqual(rows[:4], list(build_data.records(4, 2026))[1:])
        seen = set()
        for row in rows:
            cards = row['actions']
            self.assertIsNone(cards[0]['id'])
            self.assertEqual(len(set(a['id'] for a in cards)), 5)
            opts = {k: row[k] for k in ('delay', 'towers', 'pull')}
            key = (row['a'], *opts.values(), frozenset(a['id'] for a in cards))
            self.assertNotIn(key, seen)
            seen.add(key)
            for action in cards:
                aid = action['id']
                result = duel.calculate(row['a'], aid, **opts)
                self.assertIn(result['status'], ('clear', 'leak'))
                self.assertIsNotNone(result['time'])
                if aid is not None:
                    self.assertEqual(result['effectiveDelay'], row['delay'])
                self.assertEqual(action['damage'], result['damage'])
                self.assertEqual(action['x'], features.encode(row['a'], aid, **opts))

    def test_failure_leaves_no_partial_dataset(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'rows.jsonl'
            for n, seed in [(0, 0), (2, -1), (1, 2**32), (True, 1)]:
                with self.assertRaises(ValueError):
                    build_data.generate(path, n, seed)
                self.assertFalse(path.exists())
            with patch.object(build_data, '_attacks', side_effect=RuntimeError('interrupted')):
                with self.assertRaises(RuntimeError):
                    build_data.generate(path, 10, 42)
            self.assertFalse(path.exists())

    def test_benchmark_cli_runs_with_no_external_executables(self):
        with TemporaryDirectory() as directory:
            out = Path(directory) / 'run'
            env = dict(os.environ, PATH='', PYTHONIOENCODING='utf-8', OPENBLAS_NUM_THREADS='1')
            result = subprocess.run(
                [sys.executable, '-m', 'training.benchmark', '--out', str(out),
                 '--device', 'cpu', '--seeds', '2026', '--contexts', '15', '--epochs', '1'],
                cwd=Path(__file__).resolve().parents[1], env=env, capture_output=True,
                encoding='utf-8', timeout=90)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(len((out / 'summary.csv').read_text().splitlines()), 7)
            for method in ('bandit', 'supervised'):
                policy = json.loads((out / f'{method}-2026' / 'policy.json').read_text(encoding='utf-8'))
                self.assertEqual(policy['dataDigest'], sha256((out / 'benchmark.jsonl').read_bytes()).hexdigest())
