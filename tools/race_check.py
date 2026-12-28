#!/usr/bin/env python3
"""Exercise the real HTTP API: three invited helpers race to accept one ask.

Run against a deployment you own or have permission to test:
    python tools/race_check.py https://your-app.example --trials 20

Uses only the Python standard library. Each trial creates its own private demo block
and makes three simultaneous HTTP POST requests. No student data is involved.
"""
import argparse
import concurrent.futures
import json
import statistics
import sys
import threading
import time
import urllib.error
import urllib.request


def post(base_url, path, token=None, payload=None, timeout=20):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = f'Bearer {token}'
    request = urllib.request.Request(
        base_url + path,
        data=json.dumps(payload if payload is not None else {}).encode('utf-8'),
        headers=headers,
        method='POST',
    )
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            result = json.loads(response.read().decode('utf-8'))
            status = response.status
    except urllib.error.HTTPError as error:
        status = error.code
        try:
            result = json.loads(error.read().decode('utf-8'))
        except (ValueError, UnicodeError):
            result = {'error': 'UNREADABLE_RESPONSE'}
    return status, result, (time.perf_counter() - started) * 1000


def run_trial(base_url, timeout):
    status, demo, _ = post(base_url, '/api/demo', timeout=timeout)
    if status != 200:
        raise RuntimeError(f'Demo creation failed: HTTP {status}, {demo}')
    phones = demo.get('phones', [])
    borrowers = [phone for phone in phones if phone.get('role') == 'borrower']
    helpers = [phone for phone in phones if phone.get('role') == 'helper']
    if len(borrowers) != 1 or len(helpers) != 3:
        raise RuntimeError('Expected one borrower and exactly three helpers in the demo response')
    status, ask, _ = post(
        base_url, '/api/asks', token=borrowers[0]['token'],
        payload={'typeId': demo['typeId'], 'minutes': 120}, timeout=timeout,
    )
    if status != 200 or ask.get('status') != 'open' or ask.get('asked') != 3:
        raise RuntimeError(f'Expected an open ask sent to 3 helpers; got HTTP {status}: {ask}')

    # Barrier releases all workers together; the database must choose just one winner.
    barrier = threading.Barrier(3)
    def accept(helper):
        barrier.wait(timeout=timeout)
        return post(base_url, f"/api/asks/{ask['id']}/accept", token=helper['token'], timeout=timeout)

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
        results = list(executor.map(accept, helpers))
    winners = [r for r in results if r[0] == 200 and r[1].get('accepted') is True]
    losers = [r for r in results if r[0] == 200 and r[1].get('accepted') is False]
    passed = len(winners) == 1 and len(losers) == 2
    return passed, results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base_url', help='Live app origin, e.g. https://anyone.example')
    parser.add_argument('--trials', type=int, default=20)
    parser.add_argument('--timeout', type=float, default=20)
    args = parser.parse_args()
    if not args.base_url.startswith(('https://', 'http://')):
        parser.error('base_url must start with https:// or http://')
    if args.trials < 1 or args.trials > 100:
        parser.error('--trials must be between 1 and 100')
    base_url = args.base_url.rstrip('/')
    latencies = []
    passed = 0
    for trial in range(1, args.trials + 1):
        try:
            ok, results = run_trial(base_url, args.timeout)
        except Exception as error:
            print(f'Trial {trial:02d}: FAIL — {error}', flush=True)
            continue
        latencies.extend(result[2] for result in results)
        passed += int(ok)
        if ok:
            print(f'Trial {trial:02d}: PASS — 1 accepted, 2 sorted', flush=True)
        else:
            print(f'Trial {trial:02d}: FAIL — {[(r[0], r[1]) for r in results]}', flush=True)

    print(f'\nResult: {passed}/{args.trials} trials passed')
    if latencies:
        ordered = sorted(latencies)
        p95 = ordered[min(len(ordered) - 1, (95 * len(ordered) + 99) // 100 - 1)]
        print(f'Accept API latency: mean {statistics.mean(latencies):.1f} ms; '
              f'median {statistics.median(latencies):.1f} ms; '
              f'p95 {p95:.1f} ms; max {max(latencies):.1f} ms '
              f'({len(latencies)} requests)')
        print('These timings are for the HTTP accept endpoint, not the whole user journey.')
    return 0 if passed == args.trials else 1


if __name__ == '__main__':
    sys.exit(main())
