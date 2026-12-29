"""Portable JSON validation and inference, independent of Streamlit."""
import json
import unittest
from unittest.mock import patch

from dashboard import policy
from dashboard.planner import compare, solve


class PortablePolicy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = policy.bundled()
        cls.payload = json.dumps(cls.model).encode()

    def test_bundled_roundtrip_and_inference(self):
        model = policy.parse(self.payload)
        self.assertEqual(model, self.model)
        waves = [dict(attack=a, tick=t, income=i) for a, t, i in (
            ('Archers', 5, 2), ('Hog Rider', 8, 2),
            ('Skeleton Army', 5, 3), ('Balloon', 0, 0))]
        result = solve(model['deck'], waves, model=model)
        self.assertIsNotNone(result['dqn'], result['reason'])
        self.assertGreater(len(result['dqn']['steps']), 0)
        self.assertGreaterEqual(result['dqn']['damage'], result['optimal']['damage'])

    def test_compare_policies_under_same_conditions(self):
        other = policy.bundled(intensive=True)
        models = {'standard': self.model, 'intensive': other}
        waves = [dict(attack=a, tick=t, income=i) for a, t, i in (
            ('Archers', 5, 2), ('Hog Rider', 8, 2),
            ('Skeleton Army', 5, 3), ('Balloon', 0, 0))]
        result = compare(other['deck'], waves, 6, 'damage', models, .95)
        self.assertEqual([n['epochs'] for n in result['networks']], [40, 120])
        paths = [result['plans'][n['rank']-1] for n in result['networks']]
        self.assertEqual([p['damage'] for p in paths], [0, 880])
        self.assertEqual(paths[0], result['optimal'])
        self.assertNotIn('layers', json.dumps(result))
        alternate = policy.parse(self.payload)
        alternate['deck'][0] = 'Knight'
        models['custom'] = alternate
        result = compare(alternate['deck'], waves, 6, 'return', models, .8)
        self.assertEqual([n['rank'] is None for n in result['networks']], [True, True, False])
        self.assertIn('卡组', result['networks'][0]['reason'])
        self.assertEqual(result['networks'][2]['reason'], '')

    def test_only_generated_json_wrapper_is_accepted(self):
        source = policy._EXAMPLE.read_text(encoding='utf8')
        for altered in ['alert(1);'+source, source+'alert(1);',
                        source.replace('const model=', 'const model=alert(1);')]:
            with patch('dashboard.policy._EXAMPLE') as example:
                example.read_text.return_value = altered
                with self.assertRaises(ValueError):
                    policy.bundled()

    def test_bad_files_do_not_disclose_untrusted_values(self):
        for payload in [None, '', b'', b'\xff', b'<script>', b'[]', b'null', b'{',
                        b'{"format":"defense-policy-v1"}', b'[' * 2000 + b']' * 2000,
                        b'{"format":"duplicate",'+self.payload[1:],
                        self.payload.ljust(policy.LIMIT+1, b' ')]:
            with self.assertRaises(ValueError):
                policy.parse(payload)

    def test_invalid_fields_shapes_and_values(self):
        mutations = [
            (('path',), '../../private'),
            (('deck', 1), '../../private'),
            (('deck', 1), self.model['deck'][0]),
            (('deck', 1), 'Mirror'),
            (('attacks', 'train', 0), self.model['attacks']['test'][0]),
            (('attacks', 'test', 0), '<script>../../private'),
            (('attacks', 'validation'), []),
            (('epochs',), False),
            (('bestEpoch',), self.model['epochs'] + 1),
            (('bankDigest',), '../../private'),
            (('featureNames', 0), '../../private'),
            (('featureVersion',), 'unknown'),
            (('config', 'hidden'), [True, 2]),
            (('config', 'hidden'), [257]),
            (('config', 'gamma'), float('nan')),
            (('config', 'gamma'), 1.1),
            (('layers', 0, 'w', 0, 0), True),
            (('layers', 0, 'w', 0, 0), float('inf')),
            (('layers', 0, 'w', 0, 0), -10000),
            (('layers', 0, 'w', 0), [0]),
            (('layers', -1, 'b'), [1, 2]),
            (('test', 'episodes'), 0),
            (('test', 'model', 'cleanRate'), 1.5),
        ]
        for keys, value in mutations:
            with self.subTest(keys=keys, value=value):
                model = json.loads(self.payload)
                target = model
                for k in keys[:-1]:
                    target = target[k]
                target[keys[-1]] = value
                with self.assertRaises(ValueError) as ctx:
                    policy.parse(json.dumps(model).encode())
                self.assertNotIn('../../private', str(ctx.exception))
