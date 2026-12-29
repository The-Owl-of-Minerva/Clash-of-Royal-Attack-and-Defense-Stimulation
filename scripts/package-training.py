"""Package the Python trainer and standalone instructions without user files."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT/'training'
FILES = [
    '__init__.py', 'benchmark.py', 'build_data.py', 'cards.json', 'duel.py',
    'experiment.py', 'features.py', 'network.py', 'paired.py', 'requirements.txt',
    'run.py', 'sequence.py', 'sequence_benchmark.py', 'waves.py', 'test_build_data.py',
    'test_duel.py', 'test_experiment.py', 'test_network.py', 'test_paired.py', 'test_sequence.py',
    'transfer.py', 'test_transfer.py', 'test_intensive.py'
]


def main():
    dest = ROOT/'dist'/'DefenseTraining.zip'
    dest.parent.mkdir(parents=True, exist_ok=True)
    entries = [('README.md', ROOT/'docs/server.md')]
    entries.extend(('training/'+name, SOURCE/name) for name in FILES)
    with ZipFile(dest, 'w') as z:
        for name, path in entries:
            info = ZipInfo(name, (2026, 12, 30, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    print(dest)


if __name__ == '__main__':
    main()
