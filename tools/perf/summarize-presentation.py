"""用窗口 renderer 的提交结束点交叉确认 Viz 呈现时间戳；不以 RAF 代替呈现。"""
import argparse
import collections
import json
import math
from pathlib import Path

def gaps(stamps):
    return [(b - a) / 1000 for a, b in zip(stamps, stamps[1:])]

def stats(values, threshold):
    ordered = sorted(values)
    assert ordered
    return {
        'samples': len(values),
        'p50': round(ordered[math.ceil(.5 * len(ordered)) - 1], 3),
        'p95': round(ordered[math.ceil(.95 * len(ordered)) - 1], 3),
        'max': round(ordered[-1], 3),
        'long': sum(v > threshold for v in values),
        'longPct': round(100 * sum(v > threshold for v in values) / len(values), 2),
    }

def summarize(root, run, pool):
    with (root / (run + '.jsonl')).open() as source:
        info, *entries = map(json.loads, source)
    assert not info['hidden'] and 'trace' in entries[-1], '原生窗口未显示或时间线未退出'
    display_period = 1000 / info['display']['frequency']
    assert 15 < display_period < 18, '需要同一 60Hz 显示器，当前条件不可比'
    threshold = 1.5 * display_period
    with (root / (run + '.trace.json')).open() as trace:
        events = json.load(trace)['traceEvents']
    marks, shown, ends, pending = {}, set(), collections.defaultdict(list), {}
    submission = 'SubmitCompositorFrameToPresentationCompositorFrame'
    for e in events:
        name, ph = e['name'], e['ph']
        if name == 'Display::FrameDisplayed' and ph == 'I':
            shown.add(e['ts'])
        if e['pid'] != info['pid']:
            continue
        if name.startswith('p243-') and ph == 'I':
            assert name not in marks, name
            marks[name] = e['ts']
        if name == submission and ph in ('b','e'):
            key = (e['tid'], e['id2']['local'])
            if ph == 'b':
                pending[key] = e['ts']
            elif key in pending:
                ends[e['ts']].append(e['ts'] - pending.pop(key))
    result = []
    for row in entries:
        if 'label' not in row:
            continue
        label = row['label']
        lo, hi = marks[label+'-start'], marks[label+'-end']
        display = {t for t in shown if lo <= t <= hi}
        valid = sorted(display & ends.keys())
        assert len(valid) / len(display) >= .95, (run, label, len(valid), len(display))
        assert len(valid) > (hi - lo) / 50000, '呈现反馈稀疏：不可报告这一组'
        interval = gaps(valid)
        submit = [max(ends[ts]) / 1000 for ts in valid]
        assert min(submit) >= 0
        key = ('fixed' if info['fixed'] else 'default',row['name'],row['variant'])
        pool[key].append((row['gaps'],interval,submit))
        result.append(dict(phase='/'.join(key[1:]), raf=stats(row['gaps'],threshold),
                           present=stats(interval,threshold), submit=stats(submit,threshold),
                           matched=[len(valid),len(display)], shape=[row['pre'],row['post']],
                           actions=row['actions'], readbacks=row.get('readbacks'), counts=row['counts']))
    return {'run':run,'trace_events':len(events),'display_period':display_period,'threshold':threshold,'rows':result}

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('dir',type=Path)
    p.add_argument('runs',nargs='+')
    args = p.parse_args()
    pool = collections.defaultdict(list)
    runs = [summarize(args.dir,run,pool) for run in args.runs]
    assert max(r['threshold'] for r in runs) - min(r['threshold'] for r in runs) < .03
    threshold = runs[0]['threshold']
    pooled = {
        '/'.join(key): { 'runs':len(raw), **{
            metric:stats([v for row in raw for v in row[i]],threshold)
            for i,metric in enumerate(('raf','present','submit'))
        }}
        for key,raw in pool.items()
    }
    print(json.dumps({'by_run':runs,'pooled':pooled},ensure_ascii=False,indent=2))
