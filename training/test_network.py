"""Run from the project root with python -m unittest training.test_network."""
import io
import json
import sys
import unittest
from unittest.mock import patch

import numpy as np

from training.network import build


class NetworkTests(unittest.TestCase):
    def setUp(self):
        self.x = np.array([[-1, -1], [-1, 1], [1, -1], [1, 1]], np.float32)
        self.y = self.x[:, 0] * self.x[:, 1]
        self.model = build(2, [16, 8], "cpu", 3, 0.01)

    def test_cpu_steps_and_nonlinear_fit(self):
        model = self.model
        self.assertEqual(model.device, "cpu")
        pred = model.predict(self.x)
        self.assertEqual(pred.shape, (4,))
        self.assertEqual(pred.dtype, np.float32)
        first = model.update(self.x, self.y)
        self.assertAlmostEqual(first, float(np.mean((pred - self.y) ** 2)), places=6)
        for _ in range(159):
            model.update(self.x, self.y)
        self.assertEqual(model.step, 160)
        np.testing.assert_allclose(model.predict(self.x), self.y, atol=0.002)

    def test_npz_resume_matches_uninterrupted_adam(self):
        for _ in range(12):
            self.model.update(self.x, self.y)
        buf = io.BytesIO()
        snapshot = self.model.state_dict()
        np.savez_compressed(buf, **snapshot)
        other = build(2, [16, 8], "cpu", 99, 0.03)
        buf.seek(0)
        with np.load(buf, allow_pickle=False) as state:
            other.load_state_dict(state)
        for _ in range(5):
            self.assertEqual(self.model.update(self.x, self.y), other.update(self.x, self.y))
        after = other.state_dict()
        for key, expected in self.model.state_dict().items():
            np.testing.assert_array_equal(after[key], expected)
        self.assertFalse(np.array_equal(after["w0"], snapshot["w0"]))

    def test_browser_json_forward(self):
        for _ in range(3):
            self.model.update(self.x, self.y)
        layers = json.loads(json.dumps(self.model.export_layers(), allow_nan=False))
        self.assertEqual(len(layers), 3)
        self.assertEqual([np.shape(l["w"]) for l in layers], [(2, 16), (16, 8), (8, 1)])
        actual = []
        for row in self.x.tolist():
            for layer in layers:
                row = [
                    b + sum(v * weights[j] for v, weights in zip(row, layer["w"]))
                    for j, b in enumerate(layer["b"])
                ]
                if layer is not layers[-1]:
                    row = [max(0, z) for z in row]
            actual.append(row[0])
        np.testing.assert_allclose(actual, self.model.predict(self.x), atol=1e-6)

    def test_bad_inputs_and_checkpoint_leave_model_intact(self):
        initial = self.model.predict(self.x)
        for bad_y in ([], self.y[:, None], [0, np.inf, 1, 2]):
            with self.assertRaises(ValueError):
                self.model.update(self.x, bad_y)
        with self.assertRaises(ValueError):
            self.model.predict(np.ones((1, 3)))
        for key, val in (("w0", np.ones((3, 16), np.float32)), ("step", -2), ("lr", np.nan),
                         ("v_b2", np.array([-1], np.float32)), ("b2", np.array([np.nan], np.float32))):
            state = self.model.state_dict()
            state["b0"].fill(50)
            state[key] = val
            with self.assertRaises(ValueError):
                self.model.load_state_dict(state)
        self.assertEqual(self.model.step, 0)
        np.testing.assert_array_equal(self.model.predict(self.x), initial)

    def test_device_selection_without_pytorch(self):
        with patch.dict(sys.modules, {"torch": None}):
            auto = build(2, [16, 8], "auto", 3, 0.01)
            self.assertEqual(auto.device, "cpu")
            np.testing.assert_array_equal(auto.predict(self.x), self.model.predict(self.x))
            with self.assertRaisesRegex(RuntimeError, "CUDA"):
                build(2, [16, 8], "cuda", 3, 0.01)

    def test_cuda_interop_when_available(self):
        gpu = build(2, [16, 8], "auto", 9, 0.01)
        if gpu.device != "cuda":
            self.skipTest("no CUDA runtime")
        self.model.update(self.x, self.y)
        gpu.load_state_dict(self.model.state_dict())
        for _ in range(2):
            self.model.update(self.x, self.y)
            gpu.update(self.x, self.y)
        np.testing.assert_allclose(gpu.predict(self.x), self.model.predict(self.x), atol=5e-4)
        self.model.load_state_dict(gpu.state_dict())
        np.testing.assert_allclose(gpu.predict(self.x), self.model.predict(self.x), atol=1e-5)


if __name__ == "__main__":
    unittest.main()
