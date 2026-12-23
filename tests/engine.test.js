import test from 'node:test';
import assert from 'node:assert/strict';
import {rsi,channel,analyze,plan,suggestTargets,classify,riskLimits,CLASSES,RISK} from '../web/engine.js';
// Synthetic prices are test-only. They are never published as market data.
const now=Date.parse('2026-10-09T18:00:00Z');
function fixture(symbol='ABC',trend=.0003){const history=[];let d=new Date('2015-10-01T12:00:00Z'),i=0;while(d<=new Date('2026-10-08T12:00:00Z')){if(d.getUTCDay()!==0&&d.getUTCDay()!==6){const p=100*Math.exp(trend*i+.02*Math.sin(i/15));history.push({date:d.toISOString().slice(0,10),close:p,adjusted:p,volume:1000});i++;}d.setUTCDate(d.getUTCDate()+1);}return {symbol,history,info:{currency:'USD'}};}
test('Wilder RSI: rising, falling, flat',()=>{assert.equal(rsi(Array.from({length:50},(_,i)=>i+1)),100);assert.equal(rsi(Array.from({length:50},(_,i)=>50-i)),0);assert.equal(rsi(Array(50).fill(10)),50);});
test('log regression computes all channels without future data',()=>{const f=fixture();for(const y of [3,5,10]){const c=channel(f.history,y);assert.ok(c&&c.slope>0);assert.ok(c.lower<c.mid&&c.mid<c.upper);}assert.equal(channel(f.history.slice(-300),3),null);});
test('stale and future history disable execution',()=>{const f=fixture();assert.equal(analyze(f,now).fresh,true);assert.equal(analyze(f,now+10*86400000).action,'אין הוראת ביצוע');assert.equal(analyze(f,Date.parse('2020-01-01')).fresh,false);});
test('split-adjusted technical signal uses raw close only for execution prices',()=>{const f=fixture();const a=analyze(f,now);f.history.forEach(r=>r.close*=.2);const b=analyze(f,now);assert.equal(a.score,b.score);assert.equal(a.rsi,b.rsi);assert.ok(Math.abs(b.price/a.price-.2)<1e-8);});
test('reject malformed data and invalid targets',()=>{assert.throws(()=>analyze({history:[]},now));const f=fixture();f.history[10].date=f.history[9].date;assert.throws(()=>analyze(f,now));assert.throws(()=>plan([{ticker:'ABC',value:10,basis:5,target:90}],10));});
test('new cash never triggers sales and allocations conserve dollars',()=>{const assets={ABC:fixture()};const r=plan([{ticker:'ABC',value:10000,basis:8000,target:100}],3000,{},assets,now);assert.equal(r.sells.length,0);assert.ok(r.buys.reduce((s,b)=>s+b.amount,0)<=3000+.001);assert.ok(Math.abs(r.buys.reduce((s,b)=>s+b.amount,0)+r.remaining-3000)<.001);});
test('external holdings affect weights and never appear in sales',()=>{const assets={ABC:fixture(),XYZ:fixture('XYZ')};const r=plan([{ticker:'ABC',value:90000,basis:80000,target:70,external:true},{ticker:'XYZ',value:10000,basis:9000,target:30}],5000,{mode:'rebalance'},assets,now);assert.equal(r.total,105000);assert.equal(r.sells.length,0);assert.ok(r.locked.length);assert.ok(r.buys.reduce((s,b)=>s+b.amount,0)<=5000);});
test('missing and stale buy candidates retain cash',()=>{const r=plan([{ticker:'ABC',value:0,basis:0,target:100}],3000,{}, {},now);assert.equal(r.buys.length,0);assert.equal(r.remaining,3000);});
test('sale-funded plan blocked if sale data is missing',()=>{const r=plan([{ticker:'ABC',value:10000,basis:8000,target:20},{ticker:'XYZ',value:100,basis:100,target:80}],1000,{mode:'rebalance'}, {XYZ:fixture('XYZ')},now);assert.equal(r.blockedSales,true);assert.equal(r.sells.length,0);assert.equal(r.buys.length,0);});
test('rebalance reserves estimated tax, never spends more than available',()=>{const r=plan([{ticker:'ABC',value:10000,basis:8000,target:20},{ticker:'XYZ',value:1000,basis:1000,target:80}],0,{mode:'rebalance',taxRate:25},{ABC:fixture(),XYZ:fixture('XYZ')},now);assert.equal(r.sells.length,1);assert.ok(r.tax>0);assert.ok(Math.abs(r.buys.reduce((s,b)=>s+b.amount,0)+r.remaining+r.tax-r.sells[0].amount)<.001);});
test('allocation suggestion accounts for large external S&P core',()=>{const r=suggestTargets([{ticker:'VOO',value:200000,basis:200000,target:0,external:true},{ticker:'VGT',value:30000,basis:25000,target:0,external:false},{ticker:'IYW',value:2000,basis:2000,target:0,external:false}],5000,{risk:'max'});assert.ok(Math.abs(r.reduce((s,x)=>s+x.target,0)-100)<.01);assert.equal(r.find(x=>x.ticker==='IYW').target,0);assert.ok(!r.some(x=>x.ticker==='VOO'&&!x.external));assert.ok(r.find(x=>x.ticker==='VXUS').target>0);});
test('stale exchange rate blocks non-dollar execution',()=>{const f=fixture();f.fx={date:'2026-09-01'};assert.equal(analyze(f,now).fresh,false);f.fx.date='2026-10-08';assert.equal(analyze(f,now).fresh,true);});
test('young crypto funds point to the spot pair', async () => {
  const {spotAlternative}=await import('../web/engine.js');
  assert.equal(spotAlternative('BTC'),'BTC-USD');
  assert.equal(spotAlternative('IBIT'),'BTC-USD');
  assert.equal(spotAlternative('ETHA'),'ETH-USD');
  assert.equal(spotAlternative('GBTC'),null);
  assert.equal(spotAlternative('SPY'),null);
});

const row=(ticker,value,target=0,external=false)=>({ticker,value,basis:value,target,external});
const typed=(symbol,quoteType,category,trend)=>{const f=fixture(symbol,trend);Object.assign(f.info,{quoteType,category});return f;};
const stress=(rows)=>rows.reduce((s,r)=>s+r.target/100*CLASSES[r.external&&r.ticker==='PENSION'?'broad':classify(r.ticker)].loss,0);
test('classification is strict for anything unknown',()=>{
  assert.equal(classify('ZZZ'),'stock');assert.equal(classify('VOO'),'broad');assert.equal(classify('IBIT'),'crypto');
  const etf=c=>classify('ZZZ',{info:{quoteType:'ETF',category:c}});
  assert.equal(etf('Trading--Leveraged Equity'),'leveraged');assert.equal(etf('Large Growth'),'sector');assert.equal(etf('Technology'),'sector');
  assert.equal(etf('Small Value'),'broad');assert.equal(etf('Diversified Emerging Mkts'),'broad');assert.equal(etf('Intermediate Core Bond'),'bond');
  assert.equal(etf('Long Government'),'diversifier');assert.equal(etf('High Yield Bond'),'diversifier');assert.equal(etf('Ultrashort Bond'),'cash');assert.equal(etf(undefined),'sector');
});
test('a small stock holding is never scaled up into a large target',()=>{
  const r=suggestTargets([row('NVDA',1000)],99000,{risk:'high'});
  assert.ok(r.find(x=>x.ticker==='NVDA').target<=1);
});
test('suggested targets total 100% and respect the loss limit and caps for every profile',()=>{
  const portfolios=[[],[row('NVDA',50000),row('VGT',30000),row('SCHD',20000)],[row('PENSION',20000,0,true),row('TSLA',9000),row('GLD',9000)],[row('BND',40000),row('IBIT',40000)]];
  for(const risk of Object.keys(RISK))for(const horizon of ['short','medium','long'])for(const p of portfolios){
    const r=suggestTargets(p,10000,{risk,horizon}),limit=riskLimits(risk,horizon);
    assert.ok(Math.abs(r.reduce((s,x)=>s+x.target,0)-100)<.01);
    const external=p.filter(x=>x.external).reduce((s,x)=>s+x.value,0)/(p.reduce((s,x)=>s+x.value,0)+10000)*.55;
    assert.ok(stress(r)<=Math.max(limit.maxLoss,external)+.002,`${risk}/${horizon}: ${stress(r)}`);
    for(const x of r)if(!x.external&&classify(x.ticker)==='stock')assert.ok(x.target<=limit.stock*100+.02);
  }
});
test('buys of one stock stop at the weight cap',()=>{
  const p=plan([row('ABC',0,100)],10000,{risk:'high'},{ABC:fixture()},now);
  assert.ok(Math.abs(p.buys[0].amount-500)<.01);assert.deepEqual(p.limited,[{ticker:'ABC',why:'cap'}]);assert.ok(Math.abs(p.remaining-9500)<.01);
});
test('combined concentrated buys stop at the satellite cap',()=>{
  const names=['AA','BB','CC','DD','EE','FF','GG','HH','II','JJ'],assets=Object.fromEntries(names.map(n=>[n,fixture(n)]));
  const p=plan(names.map(n=>row(n,0,10)),10000,{risk:'high'},assets,now);
  assert.ok(Math.abs(p.buys.reduce((s,b)=>s+b.amount,0)-2500)<.01);
});
test('portfolio over its loss limit may buy only T-bill funds',()=>{
  const assets={VOO:typed('VOO','ETF','Large Blend'),BND:typed('BND','ETF','Intermediate Core Bond'),SGOV:typed('SGOV','ETF','Ultrashort Bond')};
  const p=plan([row('VOO',90000,90),row('BND',0,5),row('SGOV',0,5)],10000,{risk:'medium'},assets,now);
  assert.deepEqual(p.buys.map(b=>b.ticker),['SGOV']);assert.ok(p.stress.current>p.stress.limit);
});
test('bond purchases alone cannot exceed the loss limit',()=>{
  const assets={BND:typed('BND','ETF','Intermediate Core Bond')};
  for(const o of [{risk:'low'},{risk:'high',horizon:'short'}]){const p=plan([row('BND',0,100)],10000,o,assets,now);assert.ok(p.buys[0].amount>0);assert.ok(p.stress.after<=p.stress.limit+1e-9);}
});
test('suggested targets use a broad fund own worse history',()=>{
  const VOO=typed('VOO','ETF','Large Blend');VOO.history.slice(500,520).forEach(r=>r.adjusted*=.2);
  const r=suggestTargets([],10000,{risk:'high'},{VOO}),p=plan(r,10000,{risk:'high'},{VOO},now);
  assert.ok(p.stress.target<=p.stress.limit+.002,String(p.stress.target));
});
test('every plan keeps purchases inside the loss limit',()=>{
  const assets={VOO:typed('VOO','ETF','Large Blend'),SGOV:typed('SGOV','ETF','Ultrashort Bond')};
  for(const risk of Object.keys(RISK)){const p=plan([row('VOO',0,100)],10000,{risk},assets,now);assert.ok(p.stress.after<=p.stress.limit+1e-9);}
  assert.throws(()=>plan([row('VOO',0,100)],10000,{risk:'constructor'},assets,now));
});
test('timing signal gates stocks but not broad funds; leveraged funds are never bought',()=>{
  assert.equal(analyze(fixture('ABC',-.0003),now).action,'המתן');
  assert.equal(analyze(typed('VOO','ETF','Large Blend',-.0003),now).action,'קנה בהדרגה');
  assert.equal(analyze(typed('TQQQ','ETF','Trading--Leveraged Equity'),now).action,'המתן');
  assert.equal(analyze(typed('VOO','ETF','Large Blend'),now+10*86400000).action,'אין הוראת ביצוע');
});
