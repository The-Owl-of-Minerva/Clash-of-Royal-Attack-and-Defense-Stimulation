"""A scalar ReLU MLP with the same weights and Adam state on CPU and CUDA.

Matrices use (input, output) order throughout, including the JSON export.
CPU runs need only NumPy. PyTorch is loaded lazily for optional CUDA tensors.
"""
import math

import numpy as np


def _backend(device):
    if device == "cpu":
        return None
    if device not in ("cuda", "auto"):
        raise ValueError("device must be cpu, cuda or auto")
    try:
        import torch
        if not torch.cuda.is_available():
            raise RuntimeError("torch.cuda.is_available() is False")
        # Check driver/runtime compatibility before allocating a model.
        torch.empty(1, device="cuda")
    except (ImportError, OSError, AssertionError, RuntimeError) as exc:
        if device == "auto":
            return None
        raise RuntimeError(
            "CUDA 不可用。请检查 PyTorch CUDA 版本、显卡和驱动，或指定 --device cpu。"
        ) from exc
    return torch


def build(input_dim: int, hidden: list[int], device: str, seed: int, lr: float):
    """Build a fresh model. An explicit CUDA request never falls back to CPU."""
    widths = [input_dim, *hidden, 1]
    if not hidden or any(type(n) is not int or n <= 0 for n in widths):
        raise ValueError("input_dim and all hidden widths must be positive integers")
    if not math.isfinite(lr) or lr <= 0:
        raise ValueError("learning rate must be finite and positive")
    return _MLP(widths, _backend(device), seed, float(lr))


class _MLP:
    def __init__(self, widths, torch, seed, lr):
        self.torch = torch
        self.device = "cuda" if torch is not None else "cpu"
        self.depth = len(widths) - 1
        self.input_dim = widths[0]
        self.step = 0
        self.lr = lr
        self.params = {}
        rng = np.random.default_rng(seed)
        for i, (n, m) in enumerate(zip(widths, widths[1:])):
            scale = math.sqrt((2.0 if i < self.depth - 1 else 1.0) / n)
            w = rng.standard_normal((n, m), dtype=np.float32) * np.float32(scale)
            self.params[f"w{i}"] = self._tensor(w)
            self.params[f"b{i}"] = self._tensor(np.zeros(m, np.float32))
        zeros = np.zeros_like if torch is None else torch.zeros_like
        self.m = {k: zeros(p) for k, p in self.params.items()}
        self.v = {k: zeros(p) for k, p in self.params.items()}

    def _tensor(self, a):
        if self.torch is None:
            return a
        return self.torch.from_numpy(a).to("cuda", non_blocking=True)

    def _host(self, a):
        return a.copy() if self.torch is None else a.cpu().numpy()

    def _forward(self, x):
        x = np.asarray(x, dtype=np.float32, order="C")
        if x.ndim != 2 or x.shape[1] != self.input_dim or not np.isfinite(x).all():
            raise ValueError(f"expected finite X of shape (n, {self.input_dim})")
        values = [self._tensor(x)]
        for i in range(self.depth):
            z = values[-1] @ self.params[f"w{i}"]
            z += self.params[f"b{i}"]
            if i < self.depth - 1:
                if self.torch is None:
                    np.maximum(z, 0, out=z)
                else:
                    z.relu_()
            values.append(z)
        return values

    def predict(self, X):
        """Return one unrestricted score per row, as a float32 NumPy vector."""
        return self._host(self._forward(X)[-1][:, 0])

    def update(self, X, y, *, return_errors=False):
        """Optionally return pre-update absolute errors for supervised replay."""
        values = self._forward(X)
        y = np.asarray(y, dtype=np.float32, order="C")
        n = values[0].shape[0]
        if not n or y.shape != (n,) or not np.isfinite(y).all():
            raise ValueError("expected a nonempty batch and finite targets of shape (n,)")
        residual = values.pop() - self._tensor(y)[:, None]
        loss = (residual * residual).mean()
        grad = residual * (2.0 / n)
        grads = {}
        for i in reversed(range(self.depth)):
            a = values[i]
            grads[f"w{i}"] = a.T @ grad
            grads[f"b{i}"] = grad.sum(0)
            if i:
                grad = grad @ self.params[f"w{i}"].T
                grad *= a > 0
        result = float(loss)
        if not math.isfinite(result):
            raise FloatingPointError("non-finite MSE, check inputs and learning rate")
        self._adam(grads)
        if return_errors:
            return result, np.abs(self._host(residual[:, 0]))
        return result

    def _adam(self, grads):
        self.step += 1
        beta1, beta2, eps = 0.9, 0.999, 1e-8
        alpha = self.lr / (1 - beta1**self.step)
        correction = 1 - beta2**self.step
        for k, p in self.params.items():
            m, v, g = self.m[k], self.v[k], grads[k]
            if self.torch is None:
                m *= beta1
                m += (1 - beta1) * g
                v *= beta2
                v += (1 - beta2) * (g * g)
                p -= alpha * m / (np.sqrt(v / correction) + eps)
            else:
                m.mul_(beta1).add_(g, alpha=1 - beta1)
                v.mul_(beta2).addcmul_(g, g, value=1 - beta2)
                denom = (v / correction).sqrt_().add_(eps)
                p.addcdiv_(m, denom, value=-alpha)

    def export_layers(self):
        return [
            {k: self._host(self.params[f"{k}{i}"]).tolist() for k in ("w", "b")}
            for i in range(self.depth)
        ]

    def state_dict(self):
        """Return a detached numeric NPZ snapshot, including Adam moments."""
        state = {"step": np.array(self.step, np.int64), "lr": np.array(self.lr, np.float64)}
        for prefix, group in (("", self.params), ("m_", self.m), ("v_", self.v)):
            state.update({prefix + k: self._host(p) for k, p in group.items()})
        return state

    def load_state_dict(self, state):
        """Validate the entire checkpoint before replacing any live weights."""
        expected = {prefix + k for prefix in ("", "m_", "v_") for k in self.params}
        if set(state) != expected | {"step", "lr"}:
            raise ValueError("incompatible model or incomplete checkpoint")
        step, lr = np.asarray(state["step"]), np.asarray(state["lr"])
        if step.shape or step.dtype.kind not in "iu" or not 0 <= int(step) < 2**63:
            raise ValueError("invalid optimizer step")
        if lr.shape or lr.dtype.kind != "f" or not math.isfinite(float(lr)) or lr <= 0:
            raise ValueError("invalid optimizer learning rate")
        arrays = {}
        for key in expected:
            a = np.asarray(state[key])
            ref = self.params[key.split("_")[-1]]
            if a.shape != tuple(ref.shape) or a.dtype != np.float32 or not np.isfinite(a).all():
                raise ValueError(f"incompatible or non-finite model parameter {key}")
            if key.startswith("v_") and (a < 0).any():
                raise ValueError(f"negative second moment {key}")
            arrays[key] = self._tensor(a.copy(order="C"))
        for prefix, group in (("", self.params), ("m_", self.m), ("v_", self.v)):
            for k in group:
                group[k] = arrays[prefix + k]
        self.step, self.lr = int(step), float(lr)
