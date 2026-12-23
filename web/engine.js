export const VERSION = '2.0.0';
// Young crypto funds lack multi-year channels; the spot pair has the long history.
const SPOT={BTC:['BTC','IBIT','FBTC','BITB','ARKB','HODL','BRRR','EZBC','BTCO','BTCW'],ETH:['ETH','ETHA','FETH','ETHW','CETH','QETH','EZET','ETHV']};
export function spotAlternative(symbol) {
  const coin=Object.keys(SPOT).find(k=>SPOT[k].includes(symbol));
  return coin?coin+'-USD':null;
}
export const mean = a => a.reduce((s,v)=>s+v,0)/a.length;
export function rsi(prices, period=14) {
  if(prices.length<=period) return null;
  let gain=0,loss=0;
  for(let i=1;i<=period;i++){const d=prices[i]-prices[i-1];gain+=Math.max(0,d)/period;loss+=Math.max(0,-d)/period;}
  for(let i=period+1;i<prices.length;i++){const d=prices[i]-prices[i-1];gain=(gain*(period-1)+Math.max(0,d))/period;loss=(loss*(period-1)+Math.max(0,-d))/period;}
  return loss===0 ? (gain===0?50:100) : 100-100/(1+gain/loss);
}
export function channel(rows,years) {
  if(!rows.length) return null;
  const end=Date.parse(rows.at(-1).date),start=end-years*365.25*86400000;
  const a=rows.filter(r=>Date.parse(r.date)>=start);
  if(a.length<years*252*.85 || Date.parse(a[0].date)>start+60*86400000) return null;
  const xs=a.map(r=>(Date.parse(r.date)-start)/86400000),ys=a.map(r=>Math.log(r.adjusted));
  const xm=mean(xs),ym=mean(ys),slope=xs.reduce((s,x,i)=>s+(x-xm)*(ys[i]-ym),0)/xs.reduce((s,x)=>s+(x-xm)**2,0),intercept=ym-slope*xm;
  const sd=Math.sqrt(mean(xs.map((x,i)=>(ys[i]-intercept-slope*x)**2)));
  const fitted=intercept+slope*xs.at(-1),last=ys.at(-1);
  return {years,slope,annualized:Math.expm1(slope*365.25),position:sd>1e-8?(last-fitted)/(2*sd):0,sd,start,intercept,rows:a,lower:Math.exp(fitted-2*sd),mid:Math.exp(fitted),upper:Math.exp(fitted+2*sd)};
}
// ---- Risk model -----------------------------------------------------------
// `loss` is a severe-but-plausible peak-to-trough fall per type of holding, not a forecast.
// Our price history (11 years) contains no 2000- or 2008-style crash, so these floors apply
// even when the asset's own history looks calmer; a worse own history always wins.
export const CLASSES={
  cash:{label:'מזומן / אג״ח קצר מאוד',loss:0,group:'defensive'},
  bond:{label:'אג״ח מגוון',loss:.2,group:'defensive'},
  broad:{label:'קרן מניות רחבה',loss:.55,group:'broad'},
  diversifier:{label:'זהב / סחורות / אג״ח ארוך',loss:.5,group:'satellite'},
  sector:{label:'קרן סקטור / צמיחה מרוכזת',loss:.65,group:'satellite'},
  stock:{label:'מניה בודדת',loss:.75,group:'satellite'},
  crypto:{label:'קריפטו',loss:.85,group:'satellite'},
  leveraged:{label:'קרן ממונפת / הפוכה',loss:.95,group:'satellite'}
};
// maxLoss: stress limit for the whole portfolio. stock / fund / satellites: weight caps.
export const RISK={
  low:{maxLoss:.10,stock:.02,fund:.05,satellites:.05},
  medium:{maxLoss:.25,stock:.03,fund:.10,satellites:.15},
  high:{maxLoss:.40,stock:.05,fund:.15,satellites:.25},
  max:{maxLoss:.60,stock:.10,fund:.25,satellites:.40}
};
const HORIZON_LOSS={short:.05,medium:.25,long:1};
export function riskLimits(risk='high',horizon='long'){
  if(!Object.hasOwn(RISK,risk)||!Object.hasOwn(HORIZON_LOSS,horizon))throw Error('רמת סיכון או אופק אינם תקינים.');
  return {...RISK[risk],maxLoss:Math.min(RISK[risk].maxLoss,HORIZON_LOSS[horizon])};
}
const INTERNATIONAL=['VXUS','VEA','VWO','IXUS','IEFA','IEMG'];
const KNOWN={
  cash:['SGOV','BIL','SHV','USFR'],bond:['BND','AGG','SCHZ','IEF','SHY'],diversifier:['TLT','GLD','IAU'],
  broad:['SPY','VOO','IVV','SPYM','VTI','VT','RSP','QUAL','USMV','VLUE','MTUM','SPMO','SCHD','AVLV','AVUV','SCHA','IWM','IJH','IJR',...INTERNATIONAL],
  sector:['QQQ','QQQM','VUG','SCHG','VGT','IYW','XLK','SMH','SOXX','SOXQ','XLF','XLV','XLE','XLI','XLP','XLY','XLU','XLRE','XLC'],
  crypto:Object.values(SPOT).flat()
};
// Anything unrecognised is treated as a single stock, the stricter assumption.
export function classify(symbol,asset){
  const type=String(asset?.info?.quoteType||'').toUpperCase(),category=String(asset?.info?.category||'');
  if(/leveraged|inverse/i.test(category))return 'leveraged';
  if(type==='CRYPTOCURRENCY'||/digital asset/i.test(category))return 'crypto';
  if(type==='EQUITY')return 'stock';
  const known=Object.keys(KNOWN).find(k=>KNOWN[k].includes(symbol));
  if(known)return known;
  if(type!=='ETF'&&type!=='MUTUALFUND')return 'stock';
  if(/ultrashort|money market/i.test(category))return 'cash';
  if(/long government|long-term bond|high yield|emerging.markets bond|commodit|convertible|preferred/i.test(category))return 'diversifier';
  if(/bond|government|muni|inflation-protected/i.test(category))return 'bond';
  if(!/growth/i.test(category)&&/(large|mid-cap|small|foreign|global|world|diversified emerging).*(blend|value|stock|mkts)|diversified emerging/i.test(category))return 'broad';
  return 'sector';
}
export function maxDrawdown(prices){let peak=0,worst=0;for(const p of prices){peak=Math.max(peak,p);worst=Math.min(worst,p/peak-1);}return worst;}
export function volatility(prices){
  const a=prices.slice(-253),r=a.slice(1).map((p,i)=>Math.log(p/a[i])),m=mean(r);
  return Math.sqrt(mean(r.map(x=>(x-m)**2))*252);
}
export function stressLoss(symbol,asset){
  const own=asset?.history?.length?-maxDrawdown(asset.history.map(r=>r.adjusted)):0;
  return Math.max(CLASSES[classify(symbol,asset)].loss,own);
}
// An account with an unknown name (a pension, say) is assumed to hold broad equities.
function profile(r,assets){
  const known=assets[r.ticker]||Object.values(KNOWN).some(a=>a.includes(r.ticker));
  if(r.external&&!known)return {cls:'broad',group:'broad',loss:CLASSES.broad.loss,assumed:true};
  const cls=classify(r.ticker,assets[r.ticker]);
  return {cls,group:CLASSES[cls].group,loss:stressLoss(r.ticker,assets[r.ticker]),assumed:false};
}
export function analyze(asset,now=Date.now()) {
  if(asset?.info?.currency && asset.info.currency!=='USD') throw Error('גרסה זו תומכת בניירות הנסחרים בדולר בלבד.');
  const rows=asset?.history||[];
  if(rows.length<210) throw Error('נדרשים לפחות 210 ימי מסחר תקינים לניתוח.');
  if(rows.some((r,i)=>!(r.close>0&&r.adjusted>0&&Number.isFinite(r.close)&&Number.isFinite(r.adjusted))||!Number.isFinite(Date.parse(r.date))||(i&&r.date<=rows[i-1].date))) throw Error('סדרת המחירים אינה תקינה או אינה ממוינת.');
  const p=rows.map(r=>r.adjusted),last=p.at(-1),price=rows.at(-1).close;
  const ma50=mean(p.slice(-50)),ma200=mean(p.slice(-200)),hi=Math.max(...p.slice(-252)),momentum=last/p.at(-127)-1;
  const age=(now-Date.parse(rows.at(-1).date+'T23:59:59Z'))/86400000;
  const fxAge=asset.fx?(now-Date.parse(asset.fx.date+'T23:59:59Z'))/86400000:0;
  const fresh=age>=-1&&age<=5&&Number.isFinite(fxAge)&&fxAge>=-1&&fxAge<=5;
  const strength=rsi(p),vol=mean(rows.slice(-20).map(r=>r.volume||0)),volumeRatio=vol?rows.at(-1).volume/vol:null;
  const channels=[3,5,10].map(y=>channel(rows,y)).filter(Boolean),long=channels.find(c=>c.years===5)||channels[0];
  let score=0;const reasons=[];
  const add=(yes,points,text)=>{if(yes){score+=points;reasons.push(text);}};
  add(last>ma200,30,'מעל ממוצע 200 יום');add(last>ma50,15,'מעל ממוצע 50 יום');add(ma50>ma200,15,'ממוצע 50 מעל 200');add(momentum>0,15,'מומנטום חצי־שנתי חיובי');add(strength>=40&&strength<=65,15,'RSI בטווח 40–65');add(long&&long.slope>0&&long.position<.5,10,'בערוץ עולה, מתחת לאמצע המחצית העליונה');
  const cls=classify(asset.symbol,asset),extended=strength>70||(last/ma50-1)>.12||Boolean(long&&long.position>1);
  // `technical` is the timing signal alone. It gates concentrated holdings only: see scripts/backtest.mjs.
  const technical=extended?'extended':score>=70&&last>ma200?'buy':'weak';
  let action='המתן',timing='בדוק שוב לאחר חזרה מעל ממוצע 200 יום',stages=3;
  if(technical==='buy'){action='קנה בהדרגה';timing='שליש כעת; שליש בעוד 30 יום; שליש בעוד 60 יום. בדוק מחדש לפני כל שלב.';}
  if(technical==='extended'){action='המתן לכניסה';timing='בדוק מחדש כשהמחיר עד 3% מעל MA50, RSI עד 65, ועדיין מעל MA200.';}
  if(cls==='broad'){action='קנה בהדרגה';timing='שליש כעת; שליש בעוד 30 יום; שליש בעוד 60 יום. בקרן רחבה אין המתנה לאות טכני; הסיכון מנוהל דרך משקל הקרן בתיק.';}
  if(cls==='cash'){action='קנה בהדרגה';timing='אפשר לקנות בפעם אחת; אין יתרון לפיצול בקרן מזומן.';stages=1;}
  if(cls==='leveraged'){action='המתן';timing='קרן ממונפת או הפוכה אינה מתאימה להחזקה ארוכה. הכלי אינו נותן עבורה הוראת קנייה.';}
  if(!fresh){action='אין הוראת ביצוע';timing='רענן נתונים לפני החלטה. מחירים ישנים או עתידיים אינם בסיס לפעולה.';}
  return {cls,technical,stages,stressLoss:stressLoss(asset.symbol,asset),maxDrawdown:maxDrawdown(p),volatility:volatility(p),price,last,ma50:ma50*price/last,ma200:ma200*price/last,above50:last/ma50-1,above200:last/ma200-1,fromHigh:last/hi-1,momentum,rsi:strength,volumeRatio,channels,score,reasons,action,timing,fresh,date:rows.at(-1).date,age,entry:ma50*price/last*1.03};
}
export function validatePortfolio(rows) {
  const seen=new Set();
  for(const r of rows){if(!/^[A-Z0-9.^=-]{1,20}$/.test(r.ticker)||seen.has(r.ticker))throw Error('טיקר חסר, לא תקין או כפול. איחד אחזקות באותו טיקר לשורה אחת.');seen.add(r.ticker);
    for(const k of ['value','target','basis'])if(!Number.isFinite(r[k])||r[k]<0)throw Error('הסכומים ואחוזי היעד חייבים להיות מספרים שאינם שליליים.');if(r.target>100)throw Error('יעד אינו יכול לחרוג מ־100%.');}
}
const US_CORE=['VOO','VTI','SPYM','IVV','SPY'];
export function suggestTargets(input,cash=0,{risk='high',horizon='long'}={},assets={}){
  validatePortfolio(input);
  if(!Number.isFinite(cash)||cash<0)throw Error('סכום מזומן לא תקין.');
  const limits=riskLimits(risk,horizon),rows=input.map(r=>({...r})),total=rows.reduce((s,r)=>s+r.value,0)+cash;
  if(total<=0)throw Error('הזן שווי תיק או כסף חדש לפני הצעת יעדים.');
  const info=new Map(),of=r=>{if(!info.has(r))info.set(r,profile(r,assets));return info.get(r);};
  const own=()=>rows.filter(r=>!r.external),weight=r=>r.value/total;
  // Reuse an existing holding for a role before proposing a new fund.
  const pick=tickers=>{
    const have=own().filter(r=>tickers.includes(r.ticker)).sort((a,b)=>b.value-a.value)[0];if(have)return have;
    const ticker=tickers.find(t=>!rows.some(r=>r.ticker===t))||tickers[0],r={ticker,value:0,basis:0,target:0,external:false};
    rows.push(r);return r;
  };
  for(const r of rows)r.target=r.external?weight(r):0;
  const external=rows.filter(r=>r.external),free=1-external.reduce((s,r)=>s+r.target,0);
  const finish=()=>{for(const r of rows)r.target=Math.round(r.target*10000)/100;
    const adjustable=own().length?own():rows,largest=[...adjustable].sort((a,b)=>b.target-a.target)[0];
    largest.target=Math.round((largest.target+100-rows.reduce((s,r)=>s+r.target,0))*100)/100;return rows;};
  if(free<=.0001)return finish();
  const cashFund=()=>pick(KNOWN.cash),bondFund=()=>pick(KNOWN.bond);
  if(horizon==='short'){cashFund().target+=free;return finish();}
  // 1. Concentrated holdings: keep what exists, never add, and cut to the caps.
  const extWeight=group=>external.filter(r=>of(r).group===group).reduce((s,r)=>s+r.target,0);
  const extLoss=external.reduce((s,r)=>s+r.target*of(r).loss,0);
  const hasVgt=own().some(r=>r.ticker==='VGT'&&r.value>0);
  const sats=own().filter(r=>of(r).group==='satellite'&&r.value>0&&of(r).cls!=='leveraged'&&!(hasVgt&&r.ticker==='IYW'));
  for(const r of sats)r.target=Math.min(weight(r),['stock','crypto'].includes(of(r).cls)?limits.stock:limits.fund);
  const satSum=()=>sats.reduce((s,r)=>s+r.target,0),satLoss=()=>sats.reduce((s,r)=>s+r.target*of(r).loss,0);
  const shrink=k=>{for(const r of sats)r.target*=k;};
  const room=Math.max(0,limits.satellites-extWeight('satellite'));
  if(satSum()>room)shrink(room/satSum());
  // 2. Defensive sleeve: T-bills only at low risk, otherwise up to half bonds.
  const bondLoss=risk==='low'?0:of(bondFund()).loss;
  const bondShare=bondLoss?Math.min(.5,Math.max(0,limits.maxLoss-extLoss)/(free*bondLoss)):0,safeLoss=bondShare*bondLoss;
  const headroom=limits.maxLoss-extLoss-free*safeLoss;
  const extra=satLoss()-satSum()*safeLoss;
  if(extra>0&&extra>headroom)shrink(Math.max(0,headroom)/extra);
  // 3. Broad equities fill the stress budget that is left.
  const broadFunds=[pick(US_CORE),pick(INTERNATIONAL),...own().filter(r=>of(r).cls==='broad'&&r.value>0)];
  const broadLoss=Math.max(...broadFunds.map(r=>of(r).loss)),left=free-satSum();
  let broad=Math.min(left,Math.max(0,(limits.maxLoss-extLoss-satLoss()-left*safeLoss)/(broadLoss-safeLoss)));
  const safe=left-broad;
  if(broad>.0001){
    const extIntl=external.filter(r=>INTERNATIONAL.includes(r.ticker)).reduce((s,r)=>s+r.target,0);
    const intl=Math.min(broad,Math.max(0,.2*(broad+extWeight('broad'))-extIntl));
    if(intl>.0001)pick(INTERNATIONAL).target+=intl;
    let us=broad-intl;
    if(us>.0001){
      const others=own().filter(r=>of(r).cls==='broad'&&r.value>0&&!US_CORE.includes(r.ticker)&&!INTERNATIONAL.includes(r.ticker));
      const held=others.reduce((s,r)=>s+weight(r),0),keep=Math.min(held,us*.5);
      for(const r of others)r.target=weight(r)/held*keep;
      pick(US_CORE).target+=us-keep;
    }
  }
  if(safe>.0001){if(bondShare)bondFund().target+=safe*bondShare;cashFund().target+=safe*(1-bondShare);}
  for(let i=rows.length-1;i>=input.length;i--)if(rows[i].target<=.0001)rows.splice(i,1);
  return finish();
}
export function plan(rows,cash,{mode='cash',taxRate=0,tolerance=1,risk='high',horizon='long'}={},assets={},now=Date.now()) {
  validatePortfolio(rows);
  if(!Number.isFinite(cash)||cash<0||!Number.isFinite(taxRate)||taxRate<0||taxRate>100)throw Error('סכום מזומן או שיעור מס אינו תקין.');
  if(Math.abs(rows.reduce((s,r)=>s+r.target,0)-100)>.01)throw Error('אחוזי היעד חייבים להסתכם ב־100%, כולל הפנסיה וההשתלמות.');
  const limits=riskLimits(risk,horizon),total=rows.reduce((s,r)=>s+r.value,0)+cash;if(total<=0)throw Error('הזן שווי תיק או כסף חדש.');
  const enriched=rows.map(r=>({...r,...profile(r,assets),current:r.value/total*100,gap:total*r.target/100-r.value,analysis:assets[r.ticker]?analyze(assets[r.ticker],now):null}));
  const tradable=enriched.filter(r=>!r.external),threshold=total*tolerance/100;
  const sells=mode==='rebalance'?tradable.filter(r=>r.gap<-threshold).map(r=>{const amount=-r.gap,estimatedGain=Math.max(0,r.value-r.basis)*amount/Math.max(1,r.value);return {...r,amount,estimatedTax:estimatedGain*taxRate/100};}):[];
  const tax=sells.reduce((s,r)=>s+r.estimatedTax,0),funds=cash+sells.reduce((s,r)=>s+r.amount,0)-tax;
  const eligible=tradable.filter(r=>r.gap>0&&r.analysis?.fresh&&r.analysis.action==='קנה בהדרגה');
  const need=eligible.reduce((s,r)=>s+r.gap,0),scale=need?Math.min(1,funds/need):0;
  const wanted=eligible.map(r=>({...r,amount:r.gap*scale}));
  // Risk limits only ever reduce purchases. They never create a sale; the money stays in cash.
  const sold=new Map(sells.map(r=>[r.ticker,r.amount])),after=r=>r.value-(sold.get(r.ticker)||0);
  const cap=r=>['stock','crypto'].includes(r.cls)?limits.stock:limits.fund,isSat=r=>r.group==='satellite';
  const limited=new Map(),cut=(r,amount,why)=>{if(amount<r.amount-.005){limited.set(r.ticker,why);r.amount=Math.max(0,amount);}};
  const satellites=wanted.filter(isSat);
  for(const r of satellites)cut(r,cap(r)*total-after(r),'cap');
  const satWanted=satellites.reduce((s,r)=>s+r.amount,0),satRoom=Math.max(0,limits.satellites*total-enriched.filter(isSat).reduce((s,r)=>s+after(r),0));
  if(satWanted>satRoom)for(const r of satellites)cut(r,r.amount*satRoom/satWanted,'satellites');
  const loss=list=>list.reduce((s,r)=>s+r.amount*r.loss,0),base=enriched.reduce((s,r)=>s+after(r)*r.loss,0);
  // Bonds are served before riskier buys, but they spend the same loss budget. T-bill funds always pass. 0.05% slack absorbs rounded targets.
  let headroom=limits.maxLoss*total-base-loss(wanted.filter(r=>r.cls==='cash'));
  for(const tier of [wanted.filter(r=>r.cls==='bond'),wanted.filter(r=>r.group!=='defensive')]){
    const need=loss(tier);
    if(need>headroom+total*.0005)for(const r of tier)cut(r,r.amount*Math.max(0,headroom)/need,'stress');
    headroom-=loss(tier);
  }
  const buys=wanted.filter(r=>r.amount>=1);
  const used=buys.reduce((s,r)=>s+r.amount,0),remaining=funds-used;
  // A planned purchase can never depend on a sale without a verified recent price.
  const blockedSales=sells.some(r=>!r.analysis?.fresh);
  const finalBuys=blockedSales?[]:buys,currentLoss=enriched.reduce((s,r)=>s+r.value*r.loss,0);
  const stress={limit:limits.maxLoss,current:currentLoss/total,target:enriched.reduce((s,r)=>s+r.target/100*r.loss,0),after:(blockedSales?currentLoss:base+loss(finalBuys))/total};
  const overweight=enriched.filter(r=>isSat(r)&&r.value>cap(r)*total).map(r=>({ticker:r.ticker,current:r.current,cap:cap(r)*100}));
  return {stress,overweight,limited:[...limited].map(([ticker,why])=>({ticker,why})),satellites:{current:enriched.filter(isSat).reduce((s,r)=>s+r.value,0)/total,limit:limits.satellites},total,rows:enriched,sells:blockedSales?[]:sells,buys:blockedSales?[]:buys,tax:blockedSales?0:tax,remaining:blockedSales?cash:remaining,blockedSales,locked:enriched.filter(r=>r.external&&Math.abs(r.gap)>threshold),mode};
}
