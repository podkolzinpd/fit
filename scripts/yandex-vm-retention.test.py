import importlib.util
import os
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('retention', Path(__file__).with_name('yandex-vm-retention.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class RetentionTest(unittest.TestCase):
    def test_current_recent_and_unfinished_builds_are_protected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            now = 20 * 86400
            for i in range(6):
                p = root / f'{i}-1'
                p.mkdir()
                if i != 5:
                    (p / 'FINISHED').touch()
                    os.utime(p / 'FINISHED', (i * 86400, i * 86400))
            (root / 'unrelated-user-data').mkdir()
            (root / '6-1').symlink_to(root / '0-1', target_is_directory=True)
            result = module.stale_directories(root, module.ATTEMPT, {'0-1'}, now, True)
            self.assertEqual([p.name for p in result], ['1-1'])

    def test_symlink_root_is_never_traversed(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            (path / 'actual').mkdir()
            (path / 'link').symlink_to(path / 'actual', target_is_directory=True)
            with self.assertRaises(ValueError):
                module.stale_directories(path / 'link', module.ATTEMPT, set(), 0)

    def test_image_retention_preserves_current_recent_used_and_non_api_images(self):
        names = ['localhost/fit-api:' + str(i) * 40 for i in range(6)]
        images = [(name, i * 86400) for i, name in enumerate(names)] + [('ghcr.io/jitsi/web:stable', 0)]
        self.assertEqual(module.stale_images(images, {names[0], names[1]}, 20 * 86400), [names[2]])


if __name__ == '__main__':
    unittest.main()
