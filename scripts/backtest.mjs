// Replays the engine on real history without look-ahead. Usage: node scripts/backtest.mjs market.json
// Limits: ~11 years, one mostly rising market, today's surviving tickers only, overlapping windows, no costs or tax.
import fs from 'node:fs';
import {analyze,classify,suggestTargets,maxDrawdown,CLASSES} from '../web/engine.js';
const assets=JSON.parse(fs.readFileSync(process.argv[2]||'web/data/market.json')).assets;
if(!Object.keys(assets).length)throw Error('No market data. Run scripts/update_market.py first.');
const avg=a=>a.reduce((s,v)=>s+v,0)/a.length,pct=n=>(n*100).toFixed(1)+'%';
const quantile=(a,q)=>[...a].sort((x,y)=>x-y)[Math.floor(a.length*q)];
const observations=[];
for(const [symbol,asset] of Object.entries(assets)){
  const h=asset.history,cls=classify(symbol,asset);
  for(let i=252;i<h.length;i+=21){
    const a=analyze({...asset,history:h.slice(0,i+1)},Date.parse(h[i].date+'T23:59:59Z'));
    const o={cls,technical:a.technical};
    for(const n of [63,252])if(i+n<h.length){const w=h.slice(i,i+n+1).map(r=>r.adjusted/h[i].adjusted);o[n]={ret:w.at(-1)-1,dip:Math.min(...w)-1};}
    observations.push(o);
  }
}
console.log('1. What followed each timing signal (monthly checks)');
for(const cls of Object.keys(CLASSES))for(const t of ['all','buy','extended','weak']){
  const g=observations.filter(o=>o.cls===cls&&(t==='all'||o.technical===t));if(!g.length)continue;
  console.log(cls.padEnd(12),t.padEnd(9),String(g.length).padStart(5),...[63,252].map(n=>{const x=g.map(o=>o[n]).filter(Boolean);return x.length?`| ${n}d mean ${pct(avg(x.map(v=>v.ret)))} worst5% ${pct(quantile(x.map(v=>v.ret),.05))} mean dip ${pct(avg(x.map(v=>v.dip)))}`:'|';}));
}
console.log('\n2. $1,000 a month into one broad fund: wait for the signal vs always buy (idle cash earns 2%)');
for(const symbol of ['VOO','VXUS','IJR']){
  const h=assets[symbol].history;let shares=0,cash=0,always=0,paid=0;
  for(let i=252;i<h.length;i+=21){
    cash=cash*(1+.02/12)+1000;paid+=1000;always+=1000/h[i].adjusted;
    const a=analyze({...assets[symbol],history:h.slice(0,i+1)},Date.parse(h[i].date+'T23:59:59Z'));
    if(a.technical==='buy'){shares+=cash/h[i].adjusted;cash=0;}
  }
  const p=h.at(-1).adjusted;console.log(symbol.padEnd(5),`paid ${paid} | wait ${Math.round(shares*p+cash)} | always ${Math.round(always*p)}`);
}
console.log('\n3. Suggested mix for new money, monthly rebalanced (T-bill fund counted as 0% before it existed)');
const dates=assets.VOO.history.map(r=>r.date),price=s=>{const m=new Map(assets[s].history.map(r=>[r.date,r.adjusted]));let last=null;return dates.map(d=>last=m.get(d)??last);};
function simulate(name,targets){
  const series=targets.map(t=>({w:t.target/100,p:price(t.ticker)})),curve=[1];let units=series.map(s=>s.w),value=1;
  for(let i=1;i<dates.length;i++){
    units=units.map((u,j)=>{const {p}=series[j];return p[i-1]?u*p[i]/p[i-1]:u;});value=units.reduce((s,v)=>s+v,0);curve.push(value);
    if(i%21===0)units=series.map(s=>s.w*value);
  }
  const years=(Date.parse(dates.at(-1))-Date.parse(dates[0]))/31557600000;
  let worst=0;for(let i=252;i<curve.length;i++)worst=Math.min(worst,curve[i]/curve[i-252]-1);
  const stress=targets.reduce((s,t)=>s+t.target/100*CLASSES[classify(t.ticker,assets[t.ticker])].loss,0);
  console.log(name.padEnd(16),`yearly ${pct(value**(1/years)-1)} | worst fall ${pct(maxDrawdown(curve))} | worst 12m ${pct(worst)} | crash scenario -${pct(stress)} |`,targets.map(t=>`${t.ticker} ${t.target}`).join(', '));
}
for(const risk of ['low','medium','high','max'])simulate(risk,suggestTargets([],10000,{risk},assets));
simulate('previous rule',[{ticker:'VOO',target:90},{ticker:'VXUS',target:10}]);
