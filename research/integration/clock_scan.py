"""Standalone synthetic timing workload. No Sigil imports, disk input or network."""
from math import isfinite
from statistics import median
from time import perf_counter_ns

def generate(n):
    return [((1+i//25,i%25,1+i%3,1+i%20), 4294967295 if i%13==0 else 0,
             101 if i%17==0 else 90,100 if i%11==0 else 150,(i%101)/100,0.8)
            for i in range(n)]

def select(rows, d):
    chosen = []
    last = None
    visible = 0
    for index,(key,allow,start,end,score,confidence) in enumerate(rows):
        if key != last:
            if last is not None and key < last:
                raise ValueError("Unsorted input")
            last = key
            visible = 0
            kept = False
        if start > d:
            continue
        visible += 1
        if visible > 1:
            if kept:
                chosen.pop()
                kept = False
            continue
        symbol,_,unit,count = key
        if (symbol > 0 and 1 <= unit <= 3 and count > 0 and (allow == 0 or allow == symbol)
                and d < end and isfinite(score) and 0 <= score <= 1 and 0 < confidence <= 1):
            chosen.append(index)
            kept = True
    return chosen

if __name__ == "__main__":
    for size in (12500,250000):
        rows = generate(size)
        times = []
        for k in range(19):
            start = perf_counter_ns()
            result = select(rows,100)
            times.append(perf_counter_ns() - start)
        print(size,len(result),sum(result),median(times[4:]))
