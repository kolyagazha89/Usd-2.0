#!/usr/bin/env python3
"""Bounded diagnostics using only existing unprivileged runner access."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess

TARGETS = (
    ('frontend_release_https', 'https://app.usd-russia.ru/usd-release.json', (200,)),
    ('api_release_https', 'https://api.usd-russia.ru/release', (200,)),
    ('github_https', 'https://github.com/kolyagazha89/Usd-2.0', (200,)),
    ('ghcr_https', 'https://ghcr.io/v2/', (200, 401)),
    ('sigstore_trust_https', 'https://tuf-repo-cdn.sigstore.dev/timestamp.json', (200,)),
)
EXPECTED_COSIGN = '4629c757b7618056f8ddd7e2625ae9fdd94c0372a65049520bc7d9df9efc7f71'
SHA = re.compile(r'[a-f0-9]{40}')
INVOCATION = re.compile(r'[a-f0-9]{32}')
REASONS = {
    **dict.fromkeys(('STARTING', 'FETCHING_SOURCE', 'ACQUIRING_IMAGES', 'CHECKING_POLICY', 'CHECKING_CI',
                     'BACKING_UP', 'CHECKING_MIGRATIONS', 'RESTORING_BACKUP', 'APPLYING_MIGRATIONS', 'RELEASING'), 'running'),
    **dict.fromkeys(('SOURCE_UNAVAILABLE', 'IMAGES_PENDING', 'SIGNATURES_PENDING', 'CI_PENDING', 'MAIN_ADVANCED',
                     'INSUFFICIENT_RESOURCES', 'BACKUP_STORAGE_UNAVAILABLE', 'BACKUP_NOT_READY', 'BACKUP_DAILY_BUDGET', 'RESTORE_REHEARSAL_FAILED',
                     'RELEASE_BUSY', 'PRE_SWITCH_RETRY'), 'waiting'),
    **dict.fromkeys(('DEPLOY_DISABLED', 'SCHEMA_POLICY_MISSING', 'SCHEMA_BASELINE_MISMATCH', 'BACKUP_POLICY_MISSING',
                     'HELPER_UPGRADE_REQUIRED', 'CI_FAILED', 'MIGRATION_CHECK_FAILED', 'QUARANTINED', 'SCHEMA_MUTATION_UNRESOLVED',
                     'CURRENT_RELEASE_INCONSISTENT', 'BACKUP_ATTEMPT_CONSUMED', 'BACKUP_BUDGET_STATE_INVALID', 'RELEASE_PRECHECK_FAILED'), 'blocked'),
    **dict.fromkeys(('UNEXPECTED_FAILURE', 'MIGRATION_APPLY_FAILED', 'RELEASE_FAILED'), 'failed'),
    **dict.fromkeys(('RELEASED', 'ALREADY_CURRENT'), 'succeeded'),
}


def public_environment():
    env = {key: value for key, value in os.environ.items()
           if key.lower() in ('http_proxy', 'https_proxy', 'no_proxy')}
    env.update(PATH='/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
               GIT_TERMINAL_PROMPT='0', GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL='/dev/null')
    return env


def command(args):
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=15,
                                env=public_environment(), cwd='/', check=False)
        return result.returncode, result.stdout
    except subprocess.TimeoutExpired:
        return 28, ''
    except OSError:
        return 127, ''


def probe_http(target):
    name, url, accepted = target
    code, output = command(['curl', '-q', '--silent', '--output', '/dev/null', '--write-out', '%{http_code}',
                            '--connect-timeout', '5', '--max-time', '12', '--max-filesize', '1048576',
                            '--proto', '=https', '--max-redirs', '0', url])
    status = int(output) if re.fullmatch(r'[1-5][0-9]{2}', output) else None
    category = {5: 'proxy_dns_error', 6: 'dns_error', 7: 'connect_error', 28: 'timeout',
                35: 'tls_handshake_error', 60: 'tls_certificate_error', 127: 'tool_unavailable'}.get(code, 'transport_error')
    return {'probe': name, 'result': ('reachable' if status in accepted else 'unexpected_http_status')
            if code == 0 else category, 'http_status': status}


def probe_source():
    code, output = command(['git', '-c', 'credential.helper=', '-c', 'core.askPass=/bin/false',
                            'ls-remote', '--exit-code', 'https://github.com/kolyagazha89/Usd-2.0.git',
                            'refs/heads/main'])
    parts = output.split()
    sha = parts[0] if code == 0 and len(parts) == 2 and SHA.fullmatch(parts[0]) and parts[1] == 'refs/heads/main' else None
    return {'probe': 'git_main', 'result': 'reachable' if sha else 'source_unavailable', 'sha': sha}


def trusted_file(path):
    try:
        parent, info = path.parent.lstat(), path.lstat()
        return (stat.S_ISDIR(parent.st_mode) and parent.st_uid == 0 and not parent.st_mode & 0o022
                and stat.S_ISREG(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022)
    except OSError:
        return False


def probe_tools():
    binary = Path('/usr/local/libexec/usd-cosign')
    checksum = None
    if trusted_file(binary):
        try:
            with binary.open('rb') as stream:
                checksum = hashlib.file_digest(stream, 'sha256').hexdigest()
        except OSError:
            pass
    return {'probe': 'pinned_cosign', 'result': 'checksum_matches' if checksum == EXPECTED_COSIGN else 'missing_unreadable_or_mismatched'}


def probe_status():
    helper = Path('/usr/local/libexec/usd-deploy-status')
    if trusted_file(helper):
        code, output = command([str(helper), 'read'])
        try:
            value = json.loads(output) if code == 0 else None
            if (isinstance(value, dict) and isinstance(value.get('reason'), str)
                    and value['reason'] in REASONS and value.get('phase') == REASONS[value['reason']]
                    and type(value.get('updated_at')) is int and value['updated_at'] >= 0
                    and all(value.get(key) is None or isinstance(value.get(key), str) and SHA.fullmatch(value[key])
                            for key in ('candidate', 'completed'))
                    and (value['phase'] == 'succeeded' and value.get('candidate') is not None
                         and value.get('completed') == value['candidate']
                         or value['phase'] != 'succeeded' and value.get('completed') is None)):
                # Explicit projection: never print extra fields, raw errors or environment.
                result = {'probe': 'public_deploy_status', **{key: value.get(key) for key in
                          ('phase', 'reason', 'candidate', 'completed', 'updated_at')}}
                invocation = value.get('attempt')
                if isinstance(invocation, str) and INVOCATION.fullmatch(invocation):
                    result['invocation'] = invocation
                return result
        except (ValueError, TypeError):
            pass
    return {'probe': 'public_deploy_status', 'result': 'unavailable'}


# Only these fixed labels can leave the runner. Journal text itself may
# contain confidential operational details.
RELEASE_EVENTS = (
    ('Public primary-domain acceptance failed: Public frontend revision', 'FRONTEND_SHA_MISMATCH'),
    ('Public primary-domain acceptance failed: Public API revision', 'API_SHA_MISMATCH'),
    ('Public primary-domain acceptance failed: Public frontend route', 'FRONTEND_ROUTE_FAILED'),
    ('Public primary-domain acceptance failed: Public frontend asset', 'FRONTEND_ASSET_FAILED'),
    ('Public primary-domain acceptance failed: Public frontend does not contain', 'FRONTEND_ENTRYPOINT_FAILED'),
    ('Public primary-domain acceptance failed: Private API route', 'PRIVATE_ROUTE_CHECK_FAILED'),
    ('Public primary-domain acceptance failed: Public ', 'PUBLIC_DATA_CHECK_FAILED'),
    ('Public primary-domain acceptance failed:', 'PUBLIC_HTTPS_CHECK_FAILED'),
    ('Public prerelease acceptance failed;', 'PUBLIC_ACCEPTANCE_FAILED'),
    ('Production DB became unhealthy during release', 'DATABASE_HEALTH_FAILED'),
    ('Database container changed unexpectedly', 'DATABASE_IDENTITY_MISMATCH'),
    ('New API/frontend failed readiness checks', 'APP_READINESS_FAILED'),
    ('New API/frontend image tags do not match', 'IMAGE_IDENTITY_MISMATCH'),
    ('Previous API/frontend passed readiness after rollback', 'ROLLBACK_READY'),
    ('Release failed (exit ', 'ROLLBACK_STARTED'),
    ('CRITICAL:', 'CRITICAL_ROLLBACK_ERROR'),
)


def release_events(output, candidate, invocation):
    matched = set()
    entries = []
    for line in output.splitlines():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not isinstance(row, dict):
            continue
        ident, message = row.get('_SYSTEMD_INVOCATION_ID'), row.get('MESSAGE')
        if not isinstance(ident, str) or not INVOCATION.fullmatch(ident) or not isinstance(message, str):
            continue
        if ident == invocation or message == 'Images already available for ' + candidate:
            matched.add(ident)
        entries.append((ident, message))
    return list(dict.fromkeys(
        event for ident, message in entries if ident in matched
        for event in [next((label for prefix, label in RELEASE_EVENTS if message.startswith(prefix)), None)]
        if event is not None
    ))


def probe_release_journal(attempt):
    result = {'probe': 'release_journal', 'result': 'no_failed_release', 'events': []}
    candidate = attempt.get('candidate')
    if attempt.get('reason') not in ('RELEASE_FAILED', 'QUARANTINED') or not isinstance(candidate, str) or not SHA.fullmatch(candidate):
        return result
    code, output = command(['/usr/bin/journalctl', '--unit=usd-auto-deploy.service',
                            '--since=-12h', '--lines=500', '--output=json', '--no-pager', '--quiet'])
    events = release_events(output, candidate, attempt.get('invocation')) if code == 0 else []
    return {**result, 'result': 'matched' if events else 'unavailable_or_no_matching_events', 'events': events}


def diagnose():
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(TARGETS) + 1) as pool:
        futures = [pool.submit(probe_http, target) for target in TARGETS]
        futures.append(pool.submit(probe_source))
        network = [future.result() for future in futures]
    attempt = probe_status()
    journal = probe_release_journal(attempt)
    attempt.pop('invocation', None)
    return {'scope': 'unprivileged_runner_network_and_release_categories', 'network': network,
            'tools': probe_tools(), 'attempt': attempt, 'release_journal': journal,
            'acceptance': 'diagnostic_only_not_signature_or_deployment_acceptance'}


if __name__ == '__main__':
    print(json.dumps(diagnose(), sort_keys=True))
