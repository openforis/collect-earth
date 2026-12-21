"""The files an updater carries: python -m unittest (from utils)."""
import argparse
import contextlib
import io
import os
import tempfile
import unittest
import zipfile

import updater_payload


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


class UpdaterPayloadTest(unittest.TestCase):

    def test_carries_only_the_files_changed_or_new_since_the_baseline_and_prune_drops_the_changed(self):
        with tempfile.TemporaryDirectory() as root:
            libs, resources = os.path.join(root, "earth-libs"), os.path.join(root, "resources")
            baseline, out, jar = os.path.join(root, "baseline.txt"), os.path.join(root, "out"), os.path.join(root, "app.jar")
            write(os.path.join(libs, "a.jar"), "a")
            write(os.path.join(libs, "b.jar"), "b")
            write(os.path.join(resources, "demo", "survey.xml"), "survey")
            args = argparse.Namespace(libs=libs, resources=resources, baseline=baseline, version="2.0.0", out=out, jar=jar,
                                      previous_version="2.0.0", previous_manifest=False, updater_project=None)
            with contextlib.redirect_stdout(io.StringIO()):
                updater_payload.record(args)
                write(os.path.join(libs, "b.jar"), "b changed")
                write(os.path.join(resources, "demo", "new.xml"), "new")
                with zipfile.ZipFile(jar, "w") as z:
                    z.writestr("META-INF/MANIFEST.MF", "Manifest-Version: 1.0\nClass-Path: earth-libs/a.jar earth-libs/b.jar\n")
                updater_payload.build(args)
                shipped = sorted(os.path.relpath(os.path.join(folder, name), out).replace(os.sep, "/")
                                 for folder, _, names in os.walk(out) for name in names)
                self.assertEqual(["earth-libs/b.jar", "resources/demo/new.xml"], shipped)

                args.version = "2.0.1"
                updater_payload.prune(args)
            kept, release = updater_payload.read_baseline(baseline)
            self.assertEqual(["earth-libs/a.jar", "resources/demo/survey.xml"], sorted(kept))
            self.assertEqual("2.0.1", release)


if __name__ == "__main__":
    unittest.main()
