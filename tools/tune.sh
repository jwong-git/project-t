#!/bin/bash
# Balance table from many whole runs, 4 at a time. Usage: tools/tune.sh 100 "beginner 0" "smart 3" (player, milestones). PATCH = JSON merged into the data, to try numbers.
N=$1; shift; Q=${PIECE:-10}
for c in "$@"; do for ((i=0;i<N;i+=Q)); do echo "$c $((i+1)) $Q"; done; done | xargs -P4 -L1 node "$(dirname "$0")/cell.mjs" | python3 -c "
import sys,json
d={}
for l in sys.stdin:
  j=json.loads(l); x=d.setdefault(j['c'],{'t':[[0,0],[0,0],[0,0]],'turns':0,'k':{}})
  for i in range(3):
    for q in range(2): x['t'][i][q]+=j['t'][i][q]
  x['turns']+=j['turns']
  for k,v in j['k'].items():
    w=x['k'].setdefault(k,[0]*4)
    for q in range(4): w[q]+=v[q]
for c,x in sorted(d.items()):
  w=x['t'][2][1]
  print(c.ljust(11),' '.join(f'{100*b/a:4.0f}%({a})' if a else '  - ' for a,b in x['t']),'turns',round(x['turns']/w) if w else '-','|',' '.join(f'{k}:{100*v[1]/v[0]:.0f}%L {100*v[2]/v[0]:.0f}>{100*v[3]/v[0]:.0f}' for k,v in sorted(x['k'].items())))
"
