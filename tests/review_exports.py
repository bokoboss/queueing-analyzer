"""Reconstruct results from released CSV columns, independently of the TypeScript implementation."""
import csv
import json
import math
import re
import sys
from fractions import Fraction
from io import BytesIO, StringIO
from pathlib import Path
from statistics import NormalDist
from zipfile import ZipFile

from openpyxl import load_workbook

VARIANTS = ('G08', 'A01', 'A01-fixed', 'A02', 'A03', 'zero', 'unstable', 'critical', 'seeded',
            'grid', 'warm-loss', 'censored', 'heterogeneous', 'imported', 'decimal', 'confirmation')


def same(actual, expected, name):
    if expected is None:
        assert actual is None or actual == '', (name, actual, expected)
    else:
        assert actual is not None and math.isclose(float(actual), float(expected),
            rel_tol=1e-10, abs_tol=1e-9), (name, actual, expected)


def ticks(value):
    return round(1000 * Fraction(str(value)))


def quantile(values, level):
    # Invert the empirical CDF using integer weights, including empty states.
    k = (level * sum(w for _, w in values) + 99) // 100
    for x, w in sorted(values):
        k -= w
        if k <= 0:
            return x
    raise AssertionError('no support')


def check_des(csv_rows, run, case):
    d = run['des']
    m = d['metrics']
    v = csv_rows('Vehicle_Records')
    rows = csv_rows('Queue_History')
    spills = csv_rows('Spillback_Events')
    periods = csv_rows('Period_Results')
    outputs = {r['field']: r['value'] for r in csv_rows('Simulation_Results')}
    T = ticks(periods[-1]['end'])
    assert all(r['runId'] == run['runId'] for r in v + rows + spills + periods)
    assert len(v) == len(d['vehicles']) and len(rows) == len(d['history'])
    assert len(csv_rows('Events')) == len(d['events'])
    assert len(periods) == math.ceil(T/900000)
    counts = dict(initial=0, arrivals=0, rejected=0, departures=0, censored=0)
    waits = []
    missing = False
    for car in v:
        assert car['initial'] in ('true', 'false')
        a = ticks(car['arrival'])
        new = car['initial'] == 'false' and 0 <= a < T
        rejected = car['status'] == 'rejected'
        counts['arrivals'] += new
        counts['rejected'] += new and rejected
        leave = ticks(car['departure']) if car['departure'] else None
        counts['departures'] += leave is not None and 0 <= leave < T
        counts['initial'] += (car['initial'] == 'true' or a < 0) and not rejected and (leave is None or leave >= 0)
        counts['censored'] += leave is None and not rejected
        wait = None
        if new and not rejected:
            if car['start']:
                wait = (ticks(car['start']) - a)/1000
                waits.append(wait)
                same(car['wait'], wait, 'individual wait')
            else:
                missing = True
            if leave is not None:
                same(car['total'], (leave - a)/1000, 'time in system')
        same(car['measurementWait_s'], wait, 'workbook cohort')
    counts['residual'] = counts['initial'] + counts['arrivals'] - counts['departures'] - counts['rejected']
    counts.update(sampleSize=len(waits), sumWait=math.fsum(waits),
                  meanWait=math.fsum(waits)/len(waits) if waits and not missing else None,
                  throughput=counts['departures']*3600000/T)
    measured = [h for h in rows if 0 <= ticks(h['time']) < T and ticks(h['end']) > ticks(h['time'])]
    prev = 0
    distributions = {k: [] for k in ('q','n','x')}
    intervals = []
    excess_area = 0
    max_excess = 0
    for h in measured:
        a,b = ticks(h['time']),ticks(h['end'])
        assert prev == a and b <= T
        prev = b
        n = counts['initial'] + int(h['arrivals']) - int(h['departures']) - int(h['rejected'])
        assert n == int(h['n']) == int(h['q']) + int(h['busy'])
        lanes = json.loads(h['lanes'])
        excess = max([0]+[p['x'] - p['storage'] for p in lanes])
        same(h['x'], max(p['x'] for p in lanes), 'longest lane')
        same(h['excess'], excess, 'critical lane')
        max_excess = max(excess, max_excess)
        if excess > 0:
            if intervals and a == intervals[-1][1]:
                intervals[-1][1] = b
            else:
                intervals.append([a,b])
        excess_area += int(h['overflow'])*(b-a)
        for k, items in distributions.items():
            items.append((float(h[k]), b-a))
    assert prev == T and int(measured[-1]['n']) == counts['residual']
    assert intervals == [[ticks(r['start']), ticks(r['end'])] for r in spills]
    duration = sum(b-a for a,b in intervals)
    assert duration == sum(ticks(r['exceed']) for r in periods)
    counts.update(exceed=duration/1000, fraction=duration/T, peakExcess=max_excess, episodes=len(intervals),
                  excessVehicleSeconds=excess_area/1000)
    for key, dist in distributions.items():
        suffix = 'M' if key == 'x' else key.upper()
        counts['peak'+suffix] = max(v for v,w in dist)
        counts['mean'+suffix] = math.fsum(v*w for v,w in dist)/T
        for p in (50,85,95,99):
            same(m['time'+key.upper()]['p'+str(p)],quantile(dist,p),key)
    for key,value in counts.items():
        same(m[key],value,'JSON '+key)
        same(outputs[key],value,'CSV '+key)
    reps = csv_rows('Replications')
    stats = d['statistics']
    assert len(reps) == stats['runs'] == run['metadata']['replications']
    assert int(reps[d['replication']-1]['seed']) == m['seed']
    hits = sum(float(r['exceed']) > 0 for r in reps)
    assert hits == stats['hits']
    if stats['random']:
        n = len(reps)
        z = NormalDist().inv_cdf(.975)
        center = (2*hits+z*z)/(2*(n+z*z))
        half = z*math.sqrt(z*z+4*hits*(1-hits/n))/(2*(n+z*z))
        same(stats['risk'], hits/n, 'replication probability')
        for x,y in zip(stats['wilson'],(center-half,center+half)):
            same(x,y,'Wilson')
    else:
        assert stats['risk'] is None and stats['wilson'] is None
    for p in (50,85,95,99):
        same(stats['peak']['p'+str(p)], quantile([(float(r['peakM']),1) for r in reps],p),'replication peak')
    if case == 'G08':
        assert intervals == [[120000*i+12000,120000*i+40000] for i in range(30)]
        for name,value in dict(meanWait=27,sumWait=8100,peakM=48,peakN=8,peakQ=7,peakExcess=18,
                               exceed=840,excessVehicleSeconds=1560,departures=300,residual=0).items():
            same(counts[name],value,name)
    if case == 'imported':
        imports = csv_rows('Imported_Demand')
        assert [int(r['Allocated']) for r in imports] == [75,225]
        assert all(int(r['veh/h']) == 300 for r in imports)
    if case == 'decimal':
        imports = csv_rows('Imported_Demand')
        assert [int(r['Allocated']) for r in imports] == [45, 0]
        assert [int(r['veh/h']) for r in imports] == [2700, 0]
        assert [ticks(r['arrival']) for r in v] == [round(Fraction(i*60000,45)) for i in range(45)]
        assert [ticks(r['departure']) for r in v] == [(i+1)*2000 for i in range(45)]
        assert counts['arrivals'] == counts['departures'] == 45
        same(counts['sumWait'], 660, 'overnight total wait')
        same(counts['peakM'], 96, 'overnight peak length')
    return counts


def check_quick(q, case):
    if case in ('critical', 'unstable'):
        assert not q['stable'] and q['Wq'] is None and q['Lq'] is None
        return
    # Exact rational enumeration, using a closed geometric tail for the infinite cases.
    c = q['c']
    lam = Fraction(str(q['lambda']))
    mu = Fraction(str(q['mu']))
    if case == 'A01-fixed':
        expected = lam**2 / (2*mu*(mu-lam))
    else:
        weights = [Fraction(1)]
        for i in range(1, (5 if case=='A03' else c) + 1):
            weights.append(weights[-1]*lam/(min(c,i)*mu))
        if case == 'A03':
            pk = weights[-1]/sum(weights)
            same(q['Pblock'],pk,'PK')
            expected = sum(max(0,i-c)*w for i,w in enumerate(weights))/sum(weights)
            lam *= 1-pk
        else:
            rho = lam/(c*mu)
            p0 = 1/(sum(weights[:-1])+weights[-1]/(1-rho))
            expected = p0*weights[-1]*rho/(1-rho)**2
        same(sum(q['pn']) + q['tail'],1,'probability mass')
    same(q['throughput'],lam,'admissions')
    same(q['Lq'],expected,'Lq')
    same(q['Wq'],3600*expected/lam,'Wq')


def check(path, recalc=None):
    with ZipFile(path) as package:
        manifest = json.loads(package.read('manifest.json'))
        stem = 'QA2-'+manifest['runId']
        doc = json.loads(package.read(stem+'.json'))
        run = doc['run']
        assert manifest['metadata'] == run['metadata']
        def rows(name):
            stream = StringIO(package.read('data/'+name+'.csv').decode('utf-8-sig'))
            return list(csv.DictReader(stream))

        assert 'Private' not in package.read('AI-redacted.md').decode('utf-8')
        book = load_workbook(BytesIO(package.read(stem+'.xlsx')),read_only=True,data_only=True)
        if 'des' in run:
            counts = check_des(rows,run,path.stem)
            cells = dict(list(book['Simulation Results'].values)[1:])
            for k,value in counts.items():
                same(cells[k],value,'XLSX '+k)
        else:
            q = run['quick']
            check_quick(q, path.stem)
            cells = dict(list(book['Analytical Results'].values)[1:])
            for k in ('mu','lambda','Wq','Lq','throughput','Pblock','rho','utilization'):
                same(cells[k],q[k],k)
        steps = {t['stepId']:t for t in run['trace']}
        for r in rows('CalculationSteps'):
            t = steps[r['stepId']]
            assert t['runId'] == r['runId'] == run['runId'] and r['unit'] == t['unit']
            same(r['rawValue'], t['rawValue'], 'trace')
        if doc['comparison']:
            evidence = rows('Comparison_Steps')
            ids = set(r['runId'] for r in evidence)
            for alt in doc['comparison']:
                assert alt['runId'] in ids
                baseline = alt['pairedBaseline'] if alt.get('pairedBaseline') else doc['comparison'][0]
                delta = next(t for t in alt['trace'] if t['stepId']=='delta')
                assert delta['operands']['baselineRunId'] == baseline['runId'] in ids
                base = delta['operands']['b']
                same(alt['delta'],alt['value']-base,'alternative')
                same(alt['percent'],100*(alt['value']-base)/base if base else None,'percent')
        if recalc:
            book.close()
            book = load_workbook(recalc,read_only=True,data_only=True)
            assert book['Run Metadata']['B2'].value == run['runId']
        for label,engine,formula,diff in list(book['Formula Checks'].values)[1:]:
            same(formula,engine,label)
            same(diff,0,label)
        book.close()
        print(path.stem,run['runId'],'verified', 'recalculated' if recalc else 'cached')


def without_formula_cache(case, ui=False):
    """The copy must be re-evaluated by an external spreadsheet application."""
    target = Path('tmp/office-ui-input' if ui else 'tmp/office-input', case+'.xlsx')
    target.parent.mkdir(parents=True,exist_ok=True)
    changed = 0
    folder = Path('output/samples' if ui else 'output/report-checks')
    with ZipFile(folder / (case+'.xlsx')) as source, ZipFile(target,'w') as dest:
        for item in source.infolist():
            raw = source.read(item)
            if item.filename.startswith('xl/worksheets/sheet') and item.filename.endswith('.xml'):
                raw, number = re.subn(rb'(</f>)<v>[^<]*</v>',rb'\1',raw)
                changed += number
            dest.writestr(item,raw)
    assert changed >= 4
    book = load_workbook(target,read_only=True,data_only=True)
    assert book['Formula Checks']['C2'].value is None
    book.close()


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Python assertions must be enabled')
    if sys.argv[1:] == ['--prepare-ui']:
        without_formula_cache('G08', ui=True)
        sys.exit(0)
    for case in VARIANTS:
        if sys.argv[1:] == ['--prepare']:
            without_formula_cache(case)
        else:
            check(Path('output/report-checks',case+'.zip'),Path(sys.argv[1],case+'.xlsx') if len(sys.argv)>1 else None)
