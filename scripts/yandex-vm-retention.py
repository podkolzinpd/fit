"""Bounded build retention. Application data, backups and published OTA are excluded."""
import datetime
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

SHA = re.compile(r'[a-f0-9]{40}')
ATTEMPT = re.compile(r'[0-9]+-[0-9]+')
CANDIDATE = re.compile(r'[a-f0-9]{40}-[0-9]+-[0-9]+')
IMAGE = re.compile(r'localhost/fit-api:([a-f0-9]{40})')


def stale_directories(root, pattern, protected, now, receipt=False):
    if not root.exists():
        return []
    if root.is_symlink():
        raise ValueError('retention_root_rejected')
    entries = []
    for path in root.iterdir():
        if path.is_symlink() or not path.is_dir() or not pattern.fullmatch(path.name):
            continue
        marker = path / 'FINISHED' if receipt else path
        if not marker.exists() or marker.is_symlink():
            continue
        entries.append((marker.stat().st_mtime, path))
    entries.sort(key=lambda x: x[0], reverse=True)
    keep = set(protected) | {path.name for _, path in entries[:3]}
    return [path for at, path in entries if path.name not in keep and now - at > 7 * 86400]


def stale_images(images, protected, now):
    entries = sorted(((at, name) for name, at in images if IMAGE.fullmatch(name)), reverse=True)
    keep = set(protected) | {name for _, name in entries[:3]}
    return [name for at, name in entries if name not in keep and now - at > 7 * 86400]


def main():
    assert os.geteuid() == 0
    assert Path('/opt/fit-copy/PRODUCTION_ACTIVE').is_file()
    current = Path('/opt/fit/RUNNING_SHA').read_text().strip()
    assert SHA.fullmatch(current)
    protected = {current}
    incoming = Path('/opt/fit/incoming')
    if incoming.exists():
        recent = sorted((p for p in incoming.iterdir() if p.is_dir() and not p.is_symlink() and ATTEMPT.fullmatch(p.name)), key=lambda p: p.stat().st_mtime, reverse=True)[:3]
        for path in recent:
            marker = path / 'previous-sha'
            if marker.is_file() and not marker.is_symlink():
                sha = marker.read_text().strip()
                assert SHA.fullmatch(sha)
                protected.add(sha)
    current_frontend = Path('/opt/fit/frontend/current').resolve()
    assert current_frontend.parent.parent == Path('/opt/fit/frontend/candidates')
    assert CANDIDATE.fullmatch(current_frontend.parent.name)
    active_attempt = current_frontend.parent.name[41:]
    # Keep the history of the actually served frontend even after many failed
    # newer candidates, so its previous API/frontend remain available to revert.
    active_previous = incoming / active_attempt / 'previous-sha'
    if active_previous.is_file() and not active_previous.is_symlink():
        previous = active_previous.read_text().strip()
        assert SHA.fullmatch(previous)
        protected.add(previous)
    protected_images = {'localhost/fit-api:' + sha for sha in protected}
    protected_images.update(subprocess.check_output(['podman', 'ps', '-a', '--format', '{{.Image}}'], text=True).splitlines())
    now = time.time()
    frontend_candidates = Path('/opt/fit/frontend/candidates')
    protected_frontends = {current_frontend.parent.name}
    if frontend_candidates.exists():
        protected_frontends.update(p.name for p in frontend_candidates.iterdir() if CANDIDATE.fullmatch(p.name) and p.name[:40] in protected)
    plans = []
    for root, pattern, keep, receipt in [(incoming, ATTEMPT, {active_attempt}, True), (Path('/opt/fit/operations'), ATTEMPT, set(), True), (Path('/opt/fit/ota-release'), ATTEMPT, set(), True), (Path('/opt/fit/releases'), SHA, protected, False), (frontend_candidates, CANDIDATE, protected_frontends, False)]:
        plans.extend(stale_directories(root, pattern, keep, now, receipt))
    images = []
    for name in subprocess.check_output(['podman', 'images', '--format', '{{.Repository}}:{{.Tag}}'], text=True).splitlines():
        if IMAGE.fullmatch(name):
            details = json.loads(subprocess.check_output(['podman', 'image', 'inspect', name], text=True))
            created = details[0]['Created']
            images.append((name, datetime.datetime.fromisoformat(created.replace('Z', '+00:00')).timestamp()))
    removals = stale_images(images, protected_images, now)
    for path in plans:
        assert not path.is_symlink()
        shutil.rmtree(path)
    for name in removals:
        result = subprocess.run(['podman', 'image', 'rm', name], capture_output=True, text=True)
        if result.returncode and 'in use' not in result.stderr:
            raise RuntimeError('retention_image_removal_failed')
    assert Path('/opt/fit/RUNNING_SHA').read_text().strip() == current
    assert Path('/opt/fit/frontend/current').resolve() == current_frontend
    print(json.dumps({'event': 'yandex_build_retention_completed', 'directories': len(plans), 'imageCandidates': len(removals), 'diskFreeBytes': shutil.disk_usage('/').free}))


if __name__ == '__main__':
    main()
