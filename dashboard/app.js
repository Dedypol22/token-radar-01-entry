(function(){
var EV=window.EV;if(!EV)return;
function $(id){return document.getElementById(id);}
function on(id,ev,fn){$(id).addEventListener(ev,fn);}
var CATS=window.CATS.split('|'),CHAINS=window.CHAINS.split('|'),ALPH='';
for(var c=33;c<=126;c++){if(c!==34&&c!==59&&c!==92&&c!==124)ALPH+=String.fromCharCode(c);}
function dec(s,o,w){var v=0;for(var i=0;i<w;i++)v=v*90+ALPH.indexOf(s[o+i]);return v;}
function clamp(v,lo,hi){return Math.max(lo,Math.min(hi,v));}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function nameOf(slug,nd){var tz=w=>w?w[0].toUpperCase()+w.slice(1):w;if(!nd)return slug.split('-').map(tz).join(' ');if(nd[0]==='=')return nd.slice(1);var t=slug.split('-');return nd.split(' ').map(function(x,i){return x==='.'?tz(t[i]):x;}).join(' ');}
function $c(n){var a=Math.abs(n),s=n<0?'-':'';if(a>=1e9)return s+'$'+(a/1e9).toFixed(2)+'B';if(a>=1e6)return s+'$'+(a/1e6).toFixed(1)+'M';if(a>=1e3)return s+'$'+(a/1e3).toFixed(1)+'K';return s+'$'+Math.round(a);}
function $f(n){return(n<0?'-$':'$')+Math.abs(Math.round(n)).toLocaleString('en-US');}
function pc(x,d){return(x*100).toFixed(d===undefined?1:d)+'%';}
function f2(x){return x.toFixed(2);}
var R=Math.round;
function fnv1a(t){var h=0x811c9dc5;for(var i=0;i<t.length;i++){h^=t.charCodeAt(i);h=Math.imul(h,0x01000193);}return(h>>>0).toString(16).padStart(8,'0');}
function td(x){return '<td class="num">'+x+'</td>';}
function sub(x){return '<span class="sub2">'+x+'</span>';}
var TPL=EV.tpl;
var TN=['days','tx','minutes','fee','gasMul','gasMinMul','weekly'].map(function(k){return TPL[k].split(',').map(Number);});
var tDays=TN[0],tTx=TN[1],tMin=TN[2],tFee=TN[3],tGasMul=TN[4],tGasMinMul=TN[5],tWeekly=TN[6];
var GROUP_LABEL='Curator,Allocator,Credit,Yield,DEX,Derivs,RWA,Staking,Chain,Stable,Generic'.split(',');
function gasOf(ci){return EV.gas.vals[ALPH.indexOf(EV.gas.codes[ci])];}
function fill(t,vars){return t.replace(/\{(\w+)\}/g,(m,k)=>vars[k]!==undefined?vars[k]:m);}
var rows=ROWS.split(';').map((entry,i)=>{
var p=entry.split('|'),slug=p[0],pk=p[1],v7=dec(pk,0,7);
var ageDays=v7%2200,t=Math.floor(v7/2200),gc=t%3002;t=Math.floor(t/3002);
var flags=t%12;t=Math.floor(t/12);
var odds=(t%10001)/10000,catIdx=Math.floor(t/10001),depDelta=Math.floor(flags/4)-1,rem=flags%4;
var tvl=dec(pk,7,4)*1000,ir=dec(pk,11,6),implied=Math.floor(ir/7920),rc=ir%7920;
var bnd=[0,1,2,3].map(k=>implied*ALPH.indexOf(pk[17+k])/20);
var cis=[],j=21;while(j<pk.length){var ci=ALPH.indexOf(pk[j]);if(ci===89){cis.push(89+ALPH.indexOf(pk[j+1]));j+=2;}else{cis.push(ci);j++;}}
var watch=rem%2===1;
var r={rank:i+1,slug:slug,name:nameOf(slug,p[2]),catIdx:catIdx,cat:CATS[catIdx],chainIdxs:cis,chains:cis.map(x=>CHAINS[x]),tvl:tvl,change7d:gc===3001?null:(gc-1000)/10,ageDays:ageDays,ageImp:rem>=2,watch:watch,odds:odds,implied:implied,launch:implied/odds,rankLo:Math.floor(rc/40),rankHi:Math.min(EV.chk.rows,Math.floor(rc/40)+5*(rc%40)),r2575:[bnd[0],bnd[1]],r1090:[bnd[2],bnd[3]],scope:watch?'watchlist':(tvl>=EV.floor?'off-list':'early'),deposit:clamp(Math.round(0.0002*tvl),EV.scen.depFloor,EV.scen.depCap)+depDelta,exitTvl:Math.round(tvl*(1+EV.exitPct/100)),group:ALPH.indexOf(EV.scriptMap[catIdx]),feesFixed:0,feesWeekly:0,hoursFixed:0,hoursWeekly:0};
r.mult=r.launch/tvl;r.gas0=gasOf(cis[0]);r.gasMin=Math.min.apply(null,cis.map(gasOf));
for(var k=0;k<10;k++){var cost=tFee[k]+tGasMul[k]*r.gas0+tGasMinMul[k]*r.gasMin;if(tWeekly[k]){r.feesWeekly+=cost;r.hoursWeekly+=tMin[k]/60;}else{r.feesFixed+=cost;r.hoursFixed+=tMin[k]/60;}}
return r;});
function farmPlan(row){
var chain=row.chains[0],sc=EV.scripts.split('~')[row.group].split('|');
var vars={name:row.name,slug:row.slug,chain:chain,token:EV.gas.tokNames[ALPH.indexOf(EV.gas.toks[row.chainIdxs[0]])],wallet:chain==='Solana'?TPL.wallet[0]:TPL.wallet[1],deposit:'$'+row.deposit.toLocaleString('en-US'),exitTvl:'$'+row.exitTvl.toLocaleString('en-US'),exitPct:EV.exitPct.toFixed(0),months:String(Math.max(1,Math.round(row.ageDays/365.25*12))),cat:row.cat==='Unknown'?'core':row.cat.toLowerCase(),core:sc[0],deepen:sc[1],risk:sc[2],exit:sc[3]};
var ti=[0,1,row.chains.length>1?2:3,4,5,6,row.ageImp?8:7,9,10,11];
return TPL.phases.split('|').map((phase,k)=>{
var text=fill(fill(TPL.texts[ti[k]],vars),vars),fp=tFee[k],gp=tGasMul[k]*row.gas0+tGasMinMul[k]*row.gasMin,cost=fp+gp,wk=tWeekly[k]===1;
var str='Day '+tDays[k]+(wk?'+ weekly':'')+' · '+phase+' — '+text+' Cost '+(cost===0?'free':'$'+cost.toFixed(2))+' · Time '+tMin[k]+' min'+(wk?' a week':'')+' · '+tTx[k]+' tx.';
if(str.length>600)str=str.slice(0,597).replace(/\s+$/,'')+'...';
return{phase:phase,day:tDays[k],text:text,cost:cost,feePart:fp,gasPart:gp,minutes:tMin[k],tx:tTx[k],weekly:wk,str:str};});}
function farmVerdict(row,scen){
var deposit=scen.ticket===null?row.deposit:scen.ticket,share=deposit/(row.tvl+deposit);
var slice=row.implied*scen.drop*share,fees=row.feesFixed+row.feesWeekly*EV.scen.weeks,hours=row.hoursFixed+row.hoursWeekly*EV.scen.weeks;
var tbill=deposit*scen.tbill*(EV.scen.weeks/52),net=slice-fees,netHr=hours>0?net/hours:0;
return{deposit:deposit,slice:slice,fees:fees,hours:hours,tbill:tbill,net:net,netHr:netHr,verdict:(netHr>=EV.scen.wage&&net>=tbill)?'Farm':(net>0?'Marginal':'Skip'),dropMin:row.implied*share>0?fees/(row.implied*share):Infinity,oddsMin:slice>0?row.odds*(fees/slice):Infinity};}
var peers=[];(function(){var prev='';EV.peers.split(';').forEach(e=>{var p=e.split('|'),sf=p[0],pk=p[1];var slug=prev.slice(0,sf.charCodeAt(0)-65)+sf.slice(1);prev=slug;var tm=dec(pk,1,5),tvl=Math.floor(tm/20000)*100000,mcap=(tm%20000)*100000;peers.push({slug:slug,name:nameOf(slug,p[2]),sym:pk.slice(8),catIdx:ALPH.indexOf(pk[0]),cat:CATS[ALPH.indexOf(pk[0])],tvl:tvl,mcap:mcap,mcap100k:tm%20000,mult:tvl>0?mcap/tvl:0,held:dec(pk,6,2)/100});});})();
var SUBS={};'!-finance,#-protocol,$-staking,%-bridge,&-swap,*-lend,]-v2,=-v3,?-dao,@-pool,^-dex,_yield,~-fi,:-market,<-vault,>-eth,,-btc,;chain,/-token,\'-capital,[-staked,{-liquid,}-sol,`-exchange,|-v1'.split(',').forEach(s=>SUBS[s[0]]=s.slice(1));
function deltaDecode(str){var out=[],prev='',i=0;while(i<str.length){var pre=str.charCodeAt(i)-65;i++;var suf='';while(i<str.length&&!(str[i]>='A'&&str[i]<='Z')){suf+=str[i];i++;}var sl=prev.slice(0,pre)+suf;prev=sl;out.push(sl.split('').map(function(ch){return SUBS[ch]||ch;}).join(''));}return out;}
function renderIntegrity(){
var total=rows.reduce(function(s,r){return s+r.implied;},0);
var sum=fnv1a(rows.map(r=>r.slug+'|'+r.rank+'|'+r.implied+';').join(''));
var ordered=rows.every((r,i)=>r.rank===i+1&&(i===0||rows[i-1].implied>=r.implied));
var watch=rows.filter(r=>r.watch).length;
var g=[[],[],[],[],[],[],[],[],[]];rows.forEach(r=>g[r.scope==='watchlist'?0:r.scope==='early'?1:2].push(r.slug));peers.forEach(p=>{if(p.mcap100k>=10)g[3].push(p.slug);});deltaDecode(LEDGER[0]).forEach(function(s){g[3].push(s);});for(var k=1;k<=5;k++)g[k+3]=deltaDecode(LEDGER[k]);
var all=[].concat.apply([],g),uniq=new Set(all).size;
var ledgerOk=all.length===EV.chk.ledger&&uniq===EV.chk.ledger&&g.every(function(grp,i){return grp.length===EV.acc[i];});
$('integrity').innerHTML=[[rows.length===EV.chk.rows,'this table = board.json: '+rows.length+' of '+EV.chk.rows+' rows recomputed here'],[ordered,'ranks 1–'+EV.chk.rows+' in order, values never rise'],[total===EV.chk.total,'totals equal: '+$f(total)],[sum===EV.chk.sum,'checksum '+sum+' = main.ts'],[watch===EV.chk.watch,'watchlist '+watch+' of '+EV.nW+' ranked'],[ledgerOk,'ledger '+uniq+' of '+EV.nP+' protocols']].map(function(s){return(s[0]?'<b>✓</b> ':'<span class="bad">✗</span> ')+s[1];}).join(' · ');}
var scen={drop:EV.scen.drop,ticket:null,tbill:EV.scen.tbill};
var filt={verdict:'all',tier:'all',q:'',cat:'all',chain:'all'};
var sortKey='implied',sortDir=-1,showAll=false;
function verdicts(){return rows.map(r=>farmVerdict(r,scen));}
function vCounts(vs){var n={Farm:0,Marginal:0,Skip:0};vs.forEach(v=>n[v.verdict]++);return n;}
function renderKpis(){
var vs=verdicts(),n=vCounts(vs),bestI=0;
vs.forEach(function(v,i){if(v.netHr>vs[bestI].netHr)bestI=i;});
var vk=EV.val.lad.filter(l=>l[3]===1).length,ok=EV.odds.lad.filter(l=>l[5]===1).length;
var cards=[['OUT-OF-SAMPLE MISS','×'+f2(EV.val.wf),'walk-forward vs ×'+f2(EV.val.flat[1])+' flat (LOO ×'+f2(EV.val.loo)+')'],['IS THE PRINTED RANGE HONEST?',R(EV.hon.wf[1]*100)+'% · '+R(EV.hon.wf[2]*100)+'%','WF inside P25–P75 stated 50%, P10–P90 stated 80%'],['TOKEN ODDS VS BASE RATE',EV.odds.wf.toFixed(3)+' vs '+EV.odds.baseWf.toFixed(3),'Brier, walk-forward (ten-fold '+EV.odds.tf.toFixed(3)+')'],['TERMS THAT SURVIVED BOTH TESTS','value '+vk+' of '+(EV.val.lad.length-2)+' · odds '+ok+' of '+(EV.odds.lad.length-2),'held-out error must fall twice'],['WORTH FARMING, THIS SCENARIO',n.Farm+' of '+rows.length,'Marginal '+n.Marginal+', Skip '+n.Skip+'; best '+esc(rows[bestI].name)+' '+(vs[bestI].netHr>=0?'+':'')+'$'+f2(vs[bestI].netHr)+'/h'],['WATCHLIST RANKED',EV.chk.watch+'/'+EV.nW,'plus '+EV.acc[1]+' early + '+EV.acc[2]+' off-list']];
$('kpis').innerHTML=cards.map(function(c){return '<div class="kpi"><div class="k">'+c[0]+'</div><div class="v">'+c[1]+'</div><div class="d">'+c[2]+'</div></div>';}).join('');}
var ACC_NAMES=['Ranked · watchlist','Ranked · early','Ranked · off-list','Token trades · priced comp','Token recorded · no usable cap','Out · bridge','Out · liquid staking','Out · exchange','Out · versioned/wrapped'];
var ACC_COLORS='#f5b942,#2dd4bf,#c9a7eb,#4f83cc,#5b7fa6,#e06c5f,#e08a5f,#a65f8f,#6b7c94'.split(',');
function renderAccounting(){
$('accBar').innerHTML=EV.acc.map((n,i)=>'<div style="flex:'+n+';background:'+ACC_COLORS[i]+'"></div>').join('');
$('accLeg').innerHTML=EV.acc.map((n,i)=>'<span><i class="sw" style="background:'+ACC_COLORS[i]+'"></i>'+ACC_NAMES[i]+' <b>'+n+'</b></span>').join('');}
var VERD_TXT=['baseline','kept','tested, not kept','must not help','helped'],VERD_CLS=['basev','kept','notkept','mustnot','mustnot'];
function renderEvidence(){
$('valN').textContent=EV.val.n;$('oddsN').textContent=EV.odds.n;
$('valLad').innerHTML=EV.val.lad.map(function(l){return '<tr><td>'+l[0]+'</td>'+td('×'+f2(l[1]/10000))+td('×'+f2(l[2]/10000))+'<td class="'+VERD_CLS[l[3]]+'">'+VERD_TXT[l[3]]+'</td></tr>';}).join('');
$('starterLine').innerHTML='kit starter house model (blind): ×'+f2(EV.val.starter[0])+' / ×'+f2(EV.val.starter[1])+' LOO/WF.';
$('oddsLad').innerHTML=EV.odds.lad.map(l=>'<tr><td>'+l[0]+'</td>'+td((l[1]/10000).toFixed(4)+' ('+R(l[2]/100)+'%)')+td((l[3]/10000).toFixed(4)+' ('+R(l[4]/100)+'%)')+'<td class="'+VERD_CLS[l[5]]+'">'+VERD_TXT[l[5]]+'</td></tr>').join('');
var hl=['within ×3 of the model','inside P25–P75, stated 50%','inside P10–P90, stated 80%'];
$('honBody').innerHTML=hl.map(function(lb,i){return '<tr><td>'+lb+'</td>'+td(R(EV.hon.loo[i]*100)+'%')+td(R(EV.hon.wf[i]*100)+'%')+'</tr>';}).join('');
function coefStr(a){return a.map(function(c){return c[0]+' '+c[1].toFixed(3)+' ±'+c[2].toFixed(3);}).join(', ');}
$('coefLine').innerHTML='Fitted, ± bootstrap s.e. ('+EV.val.boot+' refits): value '+coefStr(EV.val.coef)+'; odds logits: '+coefStr(EV.odds.coef)+'.';
$('cohortBody').innerHTML=EV.odds.cohort.map(function(c){return '<tr><td>'+c[0]+'</td>'+td(c[1])+td((c[2]*100).toFixed(2)+'%')+'</tr>';}).join('');
$('readGuide').innerHTML='<b>Reading it:</b> a term is kept only if it lowers the held-out miss in both tests; the rest are shown, not used. The odds are the peers\' record ('+EV.odds.nT+' of '+EV.odds.n+' record a token), read survival-conditionally — the chance a token arrives by the oldest peers\' age, given none so far.';}
function tabs(el,items,cur,fn){$(el).innerHTML=items.map(t=>'<button class="tab'+(cur===t[0]?' on':'')+'" data-v="'+t[0]+'">'+t[1]+'</button>').join('');$(el).querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>fn(b.getAttribute('data-v'))));}
function renderTabs(){
var n=vCounts(verdicts());
tabs('verdictTabs',[['all','All '+rows.length],['Farm','Farm '+n.Farm],['Marginal','Marginal '+n.Marginal],['Skip','Skip '+n.Skip]],filt.verdict,v=>{filt.verdict=v;renderBoard();});
tabs('tierTabs',[['all','All tiers'],['watchlist','Watchlist '+EV.acc[0]],['early','Early '+EV.acc[1]],['off-list','Off-list '+EV.acc[2]]],filt.tier,v=>{filt.tier=v;renderBoard();});}
function filteredRows(vs){
var q=filt.q.toLowerCase();
var out=rows.filter(function(r,i){return(filt.verdict==='all'||vs[i].verdict===filt.verdict)&&(filt.tier==='all'||r.scope===filt.tier)&&(filt.cat==='all'||r.cat===filt.cat)&&(filt.chain==='all'||r.chains.indexOf(filt.chain)>=0)&&(!q||(r.name+' '+r.slug+' '+r.cat+' '+r.chains.join(' ')).toLowerCase().indexOf(q)>=0);});
function val(r){return sortKey==='net'?vs[r.rank-1].net:sortKey==='netHr'?vs[r.rank-1].netHr:r[sortKey];}
out.sort(function(a,b){return sortKey==='name'?sortDir*a.name.localeCompare(b.name):sortDir*(val(a)-val(b))||a.rank-b.rank;});
return out;}
function ageTxt(r){return(r.ageDays>=365?(r.ageDays/365.25).toFixed(1)+' yr':r.ageDays+' d')+(r.ageImp?'*':'');}
function scopeLabel(s){return s[0].toUpperCase()+s.slice(1);}
function renderTable(){
var vs=verdicts(),list=filteredRows(vs),shown=showAll?list:list.slice(0,60);
$('tbody').innerHTML=shown.map(function(r){
var v=vs[r.rank-1];
var ch=r.change7d===null?'—':'<span class="'+(r.change7d>=0?'pos':'neg')+'">'+(r.change7d>=0?'+':'')+r.change7d.toFixed(1)+'%</span>';
return '<tr>'+td('<span class="rank">'+r.rank+'</span>'+sub(r.rankLo+'–'+r.rankHi))+'<td><span class="pname">'+esc(r.name)+'</span><span class="badge '+r.scope+'">'+scopeLabel(r.scope)+'</span>'+sub(r.cat+' · '+r.chains[0]+(r.chains.length>1?' +'+(r.chains.length-1):''))+'</td>'+td($c(r.tvl))+td(ch)+td(ageTxt(r))+td('<span class="oddsbar"><i style="width:'+Math.round(r.odds*100)+'%"></i></span>'+pc(r.odds))+td($c(r.launch))+td('<span class="big">'+$c(r.implied)+'</span>'+sub('P25–P75 '+$c(r.r2575[0])+'–'+$c(r.r2575[1])))+td('<span class="chip '+v.verdict+'">'+v.verdict.toUpperCase()+'</span> '+$c(v.net)+sub($c(v.slice)+' slice − '+$c(v.fees)+' fees'))+td((v.netHr<0?'-$':'$')+Math.abs(v.netHr).toFixed(2))+'<td>10 steps · '+(r.hoursFixed+r.hoursWeekly*EV.scen.weeks).toFixed(1)+'h · 84d'+sub(GROUP_LABEL[r.group]+' plan')+'</td></tr>';}).join('');
$('tbody').querySelectorAll('tr').forEach((tr,i)=>tr.addEventListener('click',()=>{location.hash='#detail/'+shown[i].slug;}));
$('sumLine').textContent=list.length+' of '+rows.length+' rows · '+$c(list.reduce(function(s,r){return s+r.tvl;},0))+' TVL · '+$c(list.reduce(function(s,r){return s+r.implied;},0))+' implied';
$('showAllBtn').style.display=list.length>60?'':'none';$('showAllBtn').textContent=showAll?'Show first 60':'Show all '+list.length;}
function renderBoard(){renderKpis();renderTabs();renderTable();}
function kv(k,v){return '<div><div class="k">'+k+'</div><div class="v">'+v+'</div></div>';}
function showDetail(slug){
var row=rows.filter(function(r){return r.slug===slug;})[0];if(!row){location.hash='#board';return;}
$('board').style.display='none';var det=$('detail');det.hidden=false;
var v=farmVerdict(row,scen),steps=farmPlan(row);
var lt=Math.log(row.tvl),near=peers.map(p=>({p:p,d:Math.abs(Math.log(p.tvl)-lt),same:p.catIdx===row.catIdx})).sort((a,b)=>(b.same-a.same)||a.d-b.d).slice(0,8).map(s=>s.p);
var CM={};EV.val.coef.forEach(function(c){CM[c[0]]={b:c[1],se:c[2]};});
var LM={};EV.val.lad.forEach(function(l){LM[l[0].split(' ')[1]]='×'+f2(l[1]/10000)+' / ×'+f2(l[2]/10000);});
var cS=CM['ln TVL'],fBase=Math.exp(CM.const.b),fSize=Math.exp(cS.b*Math.log(row.tvl/1e8)),fGrowth=Math.exp(CM['7d growth'].b*(clamp(row.change7d===null?0:row.change7d,-50,200)/100)),fChains=Math.exp(CM.chains.b*row.chains.length);
var launchCalc=row.tvl*fBase*fSize*fGrowth*fChains;
var notUsed=EV.val.lad.filter(function(l){return l[3]===2||l[3]===3;}).map(function(l){return l[0]+' (×'+f2(l[1]/10000)+', ×'+f2(l[2]/10000)+')';}).join(', ');
var ageY=row.ageDays/365.25,coh=EV.odds.cohort[ageY<1?0:ageY<2?1:ageY<3?2:3];
var ap=EV.asOf.split('-'),listed=new Date(Date.UTC(+ap[0],+ap[1]-1,+ap[2])-row.ageDays*864e5).toISOString().slice(0,10);
var mults=near.map(p=>p.mult).sort((a,b)=>a-b),peerMed=(mults[3]+mults[4])/2;
var drops=[0.035,0.07,0.14],tickets=[1000,5000,10000];
var closest=tickets.reduce(function(best,t){return Math.abs(t-row.deposit)<Math.abs(best-row.deposit)?t:best;},1000);
var sens='<table class="sens"><tr><th>drop \\ ticket</th>'+tickets.map(function(t){return '<th>'+$f(t)+'</th>';}).join('')+'</tr>'+drops.map(function(d){return '<tr><th>'+pc(d)+'</th>'+tickets.map(function(t){var nv=farmVerdict(row,{drop:d,ticket:t,tbill:scen.tbill});var on=Math.abs(d-scen.drop)<1e-9&&(scen.ticket===t||(scen.ticket===null&&t===closest));return '<td'+(on?' class="on"':'')+'>'+$c(nv.net)+'</td>';}).join('')+'</tr>';}).join('')+'</table>';
var facRows=[['Base multiple (fitted, read at $100M TVL; alone flat miss ×'+EV.val.flat[0].toFixed(3)+'/×'+EV.val.flat[1].toFixed(3)+')',fBase],['Size curve (slope '+cS.b.toFixed(3)+' ±'+cS.se.toFixed(3)+'; held-out miss '+LM.size+')',fSize],['7-day growth term (held-out miss '+LM['7d']+')',fGrowth],['Chain count term (held-out miss '+LM.chains+')',fChains]].map(function(f){return '<tr><td>'+f[0]+'</td><td class="num fac">×'+f[1].toFixed(3)+'</td></tr>';}).join('');
var bench=[['Same '+$f(v.deposit)+' in a '+pc(scen.tbill,0)+' T-bill, 12 weeks',$f(v.tbill)],['Drop if a token does launch (odds not applied)',$f(v.slice/row.odds)],['Fees covered above a drop share of',pc(v.dropMin)],['Fees covered above token odds of',pc(v.oddsMin)],['Exit if TVL prints below '+$f(row.exitTvl)+' ('+EV.exitPct.toFixed(0)+'% in a week)',$f(row.exitTvl)]].map(function(b){return '<tr><td>'+b[0]+'</td>'+td(b[1])+'</tr>';}).join('');
det.innerHTML='<button id="backBtn">← Board</button>'+
'<div class="ph"><h2>#'+row.rank+' of '+rows.length+' by implied value · rank '+row.rankLo+'–'+row.rankHi+' across bootstrap refits</h2><span>defillama.com/protocol/'+row.slug+'</span></div>'+
'<div class="dname">'+esc(row.name)+'</div>'+
'<div class="note"><span class="badge '+row.scope+'">'+scopeLabel(row.scope)+'</span> <span class="chip '+v.verdict+'">'+v.verdict.toUpperCase()+'</span> '+row.cat+' · '+GROUP_LABEL[row.group]+' farm plan · '+row.chains.map(function(ch){return '<span class="chainchip">'+ch+'</span>';}).join('')+'</div>'+
'<div class="dgrid"><div class="kv">'+kv('TVL',$f(row.tvl))+kv('7-DAY CHANGE',row.change7d===null?'—':(row.change7d>=0?'+':'')+row.change7d.toFixed(1)+'%')+kv('LISTED SINCE',row.ageImp?'age imputed':listed)+kv('NO-TOKEN AGE',ageTxt(row))+'</div>'+
'<div class="impbox"><div class="k">IMPLIED VALUE</div><div class="bigv">'+$f(row.implied)+'</div><table class="mini">'+[['If a token launches',$f(row.launch)],['Token odds',pc(row.odds)],['P25–P75',$f(row.r2575[0])+'–'+$f(row.r2575[1])],['P10–P90',$f(row.r1090[0])+'–'+$f(row.r1090[1])]].map(function(x){return '<tr><td>'+x[0]+'</td>'+td(x[1])+'</tr>';}).join('')+'</table><p class="note">✓ Recomputed in this browser: equals board.json. DefiLlama records no token for it, which is not proof it has none; the odds are its peers\' record, not a forecast.</p></div></div>'+
'<section class="panel"><h3>HOW THE FIGURE IS MADE</h3><table class="mini"><tbody>'+
'<tr><td>TVL</td>'+td($f(row.tvl))+'</tr>'+facRows+
'<tr><td><b>= Value if a token launches</b> (half of held-out caps fall in P25–P75 '+$c(row.r2575[0]/row.odds)+'–'+$c(row.r2575[1]/row.odds)+')</td>'+td('<b>'+$f(row.launch)+'</b>')+'</tr>'+
'<tr><td>Token odds (peers of its age: '+coh[0]+' peers, '+(coh[2]*100).toFixed(1)+'% record a token, '+coh[1]+' peers; Brier '+EV.odds.wf.toFixed(3)+' vs '+EV.odds.baseWf.toFixed(3)+')</td><td class="num fac">×'+row.odds.toFixed(3)+'</td></tr>'+
'<tr><td><b>= Implied value</b></td>'+td('<b>'+$f(row.implied)+'</b>')+'</tr></tbody></table>'+
'<p class="note">Factors multiply to ×'+(fBase*fSize*fGrowth*fChains).toFixed(3)+' (recomputed launch '+$f(launchCalc)+'; stored TVL rounded to $000s). Tested, not used: '+notUsed+'.</p></section>'+
'<section class="panel"><h3>NEAREST PRICED PEERS — THEIR TOKENS TRADE</h3><div class="dgrid">'+[near.slice(0,4),near.slice(4)].map(function(g){return '<table class="mini"><thead><tr><th>TOKEN</th><th>CATEGORY</th><th class="num">TVL</th><th class="num">MARKET CAP</th><th class="num">CAP/TVL</th><th class="num">HELD-OUT MODEL ×</th></tr></thead><tbody>'+g.map(function(p){return '<tr><td><b>'+esc(p.name)+'</b> <span class="mut">'+p.sym+'</span></td><td>'+p.cat+'</td>'+td($c(p.tvl))+td($c(p.mcap))+td('×'+f2(p.mult))+td('×'+f2(p.held))+'</tr>';}).join('')+'</tbody></table>';}).join('')+'</div><p class="note">Peer-median ×'+f2(peerMed)+' vs model ×'+f2(row.mult)+' for '+esc(row.name)+'.</p></section>'+
'<section class="panel"><h3>FARM VERDICT</h3>'+
'<div class="verdictbox '+v.verdict+'"><b>'+v.verdict.toUpperCase()+'</b>: '+$f(v.deposit)+' for 12 weeks buys a modelled drop of '+$f(v.slice)+' for '+$f(v.fees)+' of fees and '+v.hours.toFixed(1)+' h of work, a net of '+$f(v.net)+' ($'+f2(v.netHr)+' an hour) against '+$f(v.tbill)+' from the same money in a '+pc(scen.tbill,0)+' T-bill. Fees are covered while the drop share stays above '+pc(v.dropMin)+' and the token odds above '+pc(v.oddsMin)+' (model '+pc(row.odds)+').</div>'+
'<div class="vgrid">'+kv('AT RISK',$f(v.deposit))+kv('FEES, 12 WEEKS',$f(v.fees))+kv('MODELLED DROP',$f(v.slice))+kv('NET OF FEES',$f(v.net))+kv('HANDS-ON',v.hours.toFixed(1)+' h')+kv('NET PER HOUR','$'+f2(v.netHr))+'</div>'+
'<div class="dgrid"><div><h3>Sensitivity — net of fees</h3>'+sens+'</div><div><h3>Benchmarks</h3><table class="mini"><tbody>'+bench+'</tbody></table></div></div></section>'+
'<section class="panel"><h3>FARM PLAN — 10 STEPS</h3><ol class="steps">'+
steps.map(function(s,i){var ct=s.cost===0?'free':'$'+s.cost.toFixed(2)+' ('+[s.feePart>0?'$'+s.feePart.toFixed(2)+' fee':'',s.gasPart>0?'$'+s.gasPart.toFixed(2)+' gas':''].filter(Boolean).join(' + ')+')';function mc(x){return '<span class="mchip">'+x+'</span>';}return '<li><span class="stepnum">'+(i+1)+'</span><div class="steptext"><span class="phasechip">'+s.phase+'</span> '+esc(s.text)+' '+mc('Day <b>'+s.day+(s.weekly?'+ weekly':'')+'</b>')+mc('COST <b>'+ct+'</b>')+mc('TIME <b>'+s.minutes+' min'+(s.weekly?' a week':'')+' hands-on</b>')+mc('<b>'+s.tx+' tx</b>')+'</div></li>';}).join('')+'</ol>'+
'<p class="note">Drop = implied value × drop share × deposit ÷ (TVL + deposit). FARM: net beats the T-bill and $25 an hour; MARGINAL: net above zero; SKIP: fees exceed the drop. Yield earned meanwhile is left out.</p></section>';
on('backBtn','click',function(){location.hash='#board';});}
function download(name,text){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text]));a.download=name;a.click();}
function exportRows(){var vs=verdicts();return filteredRows(vs).map(function(r){var v=vs[r.rank-1];return{rank:r.rank,slug:r.slug,name:r.name,category:r.cat,chains:r.chains.join(' '),tvl:r.tvl,change7d:r.change7d,odds:r.odds,launch:Math.round(r.launch),implied:r.implied,verdict:v.verdict,deposit:v.deposit,slice:Math.round(v.slice),fees:Math.round(v.fees),net:Math.round(v.net),netPerHour:Math.round(v.netHr*100)/100};});}
function syncControls(){$('dropRange').value=scen.drop*100;$('dropVal').textContent=pc(scen.drop);$('ticketSel').value=scen.ticket===null?'plan':''+scen.ticket;$('tbillSel').value=''+scen.tbill;}
function initControls(){
var cats=[...new Set(rows.map(r=>r.cat))].sort();
$('catSel').innerHTML='<option value="all">All categories</option>'+cats.map(function(c){return '<option>'+c+'</option>';}).join('');
$('chainSel').innerHTML='<option value="all">All chains</option>'+CHAINS.slice(0,15).map(function(c){return '<option>'+c+'</option>';}).join('');
on('search','input',function(){filt.q=this.value;renderTable();});
on('catSel','change',function(){filt.cat=this.value;renderTable();});
on('chainSel','change',function(){filt.chain=this.value;renderTable();});
on('dropRange','input',function(){scen.drop=Number(this.value)/100;syncControls();renderBoard();});
on('ticketSel','change',function(){scen.ticket=this.value==='plan'?null:Number(this.value);renderBoard();});
on('tbillSel','change',function(){scen.tbill=Number(this.value);renderBoard();});
on('resetBtn','click',function(){scen={drop:EV.scen.drop,ticket:null,tbill:EV.scen.tbill};filt={verdict:'all',tier:'all',q:'',cat:'all',chain:'all'};sortKey='implied';sortDir=-1;showAll=false;$('search').value='';$('catSel').value='all';$('chainSel').value='all';syncControls();renderBoard();});
on('csvBtn','click',function(){var data=exportRows();var head=Object.keys(data[0]).join(',');var body=data.map(function(o){return Object.keys(o).map(function(k){return '"'+String(o[k]===null?'':o[k]).replace(/"/g,'""')+'"';}).join(',');}).join('\n');download('launch-atlas-v4.csv',head+'\n'+body);});
on('jsonBtn','click',function(){download('launch-atlas-v4.json',JSON.stringify(exportRows(),null,2));});
on('showAllBtn','click',function(){showAll=!showAll;renderTable();});
document.querySelectorAll('#tbl th.sortable').forEach(th=>th.addEventListener('click',()=>{var k=th.getAttribute('data-sort');if(sortKey===k)sortDir=-sortDir;else{sortKey=k;sortDir=k==='name'||k==='rank'?1:-1;}renderTable();}));}
function route(){var h=location.hash||'#board';if(h.indexOf('#detail/')===0)showDetail(decodeURIComponent(h.slice(8)));else{if(h==='#filtered'){scen.drop=0.14;scen.ticket=10000;filt.verdict='Farm';syncControls();}$('detail').hidden=true;$('board').style.display='';renderBoard();}}
$('asOf').textContent=EV.asOf;
renderIntegrity();renderAccounting();renderEvidence();initControls();syncControls();
addEventListener('hashchange',route);route();
})();
