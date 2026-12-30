// One part of tools/tune.sh: player, milestones, first seed, number of runs.
import { data } from '../src/data/index.js';
import { newProgress } from '../src/run/tree.js';
import { autoRun, treeWith } from '../test/autorun.js';
const merge=(a,b)=>{for(const k in b) if(b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])&&a[k]) merge(a[k],b[k]); else a[k]=b[k];};
merge(data,JSON.parse(process.env.PATCH||'{}'));
const [p,m,f,n]=process.argv.slice(2);const t=[0,0,0].map(()=>[0,0]);let turns=0;const k={};
for(let s=+f;s<+f+ +n;s++){const r=autoRun({...newProgress(),tree:treeWith(+m,s)},s,p);
 r.stages.forEach(x=>{t[x.stage-1][0]++;t[x.stage-1][1]+=x.won?1:0;});
 if(r.stages[2]?.won) turns+=r.battles.reduce((a,b)=>a+b.turns,0);
 for(const b of r.battles){const q=k[b.stage+b.kind]??=[0,0,0,0];q[0]++;q[1]+=b.result==='win'?0:1;q[2]+=b.before;q[3]+=b.after;}}
console.log(JSON.stringify({c:p+' '+m,t,turns,k}));
