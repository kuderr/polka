"""Check release promotion without publishing or accessing the network."""
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from scripts import package

REPO = 'test/polka'
COMMIT = 'a' * 40


def run(workflow, number, **changes):
    return {
        'id': number, 'event': 'push', 'head_branch': 'main', 'head_sha': COMMIT,
        'path': f'.github/workflows/{workflow}.yml', 'status': 'completed', 'conclusion': 'success',
        'repository': {'full_name': REPO}, 'head_repository': {'full_name': REPO}, **changes,
    }


class TrialTests(unittest.TestCase):
    def test_select_latest_main_trial_only_after_ci(self):
        ci = run('ci', 42)
        trial = run('release', 40, event='workflow_dispatch')
        responses = [{'workflow_runs': [ci]}, {'workflow_runs': [trial, run('release', 30)]}]
        with patch('subprocess.check_output', side_effect=map(json.dumps, responses)) as api:
            self.assertEqual(package.trial(REPO, COMMIT), 40)
            for call, workflow in zip(api.call_args_list, ('ci', 'release'), strict=True):
                self.assertEqual(call.args[0], ['gh', 'api',
                    f'repos/{REPO}/actions/workflows/{workflow}.yml/runs?branch=main&head_sha={COMMIT}'])

    def test_unrelated_results_do_not_qualify(self):
        for change in (
            {'event': 'pull_request'}, {'head_branch': 'topic'}, {'head_branch': 'v1.5.2'},
            {'head_sha': 'b' * 40}, {'path': '.github/workflows/ci.yml'},
            {'repository': {'full_name': 'another/repo'}}, {'head_repository': {'full_name': 'fork/polka'}},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                package.successful_run([run('release', 20, **change)], REPO, 'release', COMMIT)

    def test_missing_failed_and_unfinished_runs_block_publication(self):
        green = run('ci', 10)
        for runs in ([], [green, run('ci', 20, conclusion='failure')],
                     [run('ci', 20, status='in_progress', conclusion=None), green],
                     [green, run('ci', 20, conclusion='cancelled')]):
            with self.subTest(runs=runs), self.assertRaises(ValueError):
                package.successful_run(runs, REPO, 'ci', COMMIT)


class DownloadTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        output = patch.object(package, 'OUTPUT', self.root)
        output.start()
        self.addCleanup(output.stop)
        for name in [*package.DESKTOP, 'Polka-Server.zip', 'Polka-Extension.zip', 'THIRD_PARTY.txt']:
            (self.root / name).write_bytes(b'x' * 4096)
        with zipfile.ZipFile(self.root / 'Polka-Source.zip', 'w') as archive:
            archive.writestr('Polka/source', b'x' * 4096)
            archive.comment = COMMIT.encode('ascii')
        (self.root / 'SHA256SUMS.txt').write_bytes(package.checksums())

    def test_same_commit_required_even_when_checksums_match(self):
        package.verify(COMMIT)
        with self.assertRaises(ValueError):
            package.verify('b' * 40)

    def test_modified_bytes(self):
        (self.root / 'Polka.exe').write_bytes(b'y' * 4096)
        with self.assertRaises(ValueError):
            package.verify(COMMIT)

    def test_unexpected_and_missing_files(self):
        extra = self.root / 'extra.txt'
        extra.write_text('unexpected')
        with self.assertRaises(ValueError):
            package.verify(COMMIT)
        extra.unlink()
        (self.root / 'Polka.exe').unlink()
        with self.assertRaises(ValueError):
            package.verify(COMMIT)

    def test_incomplete_manifest(self):
        manifest = self.root / 'SHA256SUMS.txt'
        manifest.write_bytes(manifest.read_bytes().split(b'\n', 1)[1])
        with self.assertRaises(ValueError):
            package.verify(COMMIT)
