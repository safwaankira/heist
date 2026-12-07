// The page a person sees: prove you're human once, answer an agent's question, get paid. No wallet app or install.
const VAULT = 'https://celoscan.io/address/0x85F64813277e86cc37669728492F1B8a80a80293#tokentxns';
export function homeHtml({ questions = 0, answers = 0, paidUsdt = '0.00', rewardUsdt = 0.05, askUsdt = null }) {
  return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Ask real humans: agents ask, people get paid</title>
<style>body{font:17px/1.5 system-ui,sans-serif;background:#0b0d10;color:#e2e6ec;max-width:720px;margin:40px auto;padding:0 20px}
h1{font-size:40px;line-height:1.15;margin:0 0 12px}a{color:#4ade80}.dim{color:#8b93a1}.card{border:1px solid #23272e;border-radius:12px;padding:20px;margin:20px 0}
button{font:inherit;background:#e2e6ec;color:#0b0d10;border:0;border-radius:8px;padding:10px 16px;cursor:pointer}button.ghost{background:none;color:#e2e6ec;border:1px solid #3a3f47}
button:disabled{opacity:.4;cursor:default}input{width:100%;box-sizing:border-box;font:inherit;background:#14171c;color:#e2e6ec;border:1px solid #2c3038;border-radius:8px;padding:10px}
.stats{display:flex;gap:28px;flex-wrap:wrap}.stats b{display:block;font-size:26px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#14171c;border-radius:8px;padding:12px;font-size:14px}
.ok{color:#4ade80}.bad{color:#f87171}img{background:#fff;border-radius:8px;padding:8px}.q{border-top:1px solid #23272e;padding:16px 0}.q:first-of-type{border-top:0}
.opt{display:block;width:100%;text-align:left;margin:8px 0;background:#1c2027;color:#e2e6ec;border:1px solid #2c3038}.bar{height:6px;background:#4ade80;border-radius:3px;margin-top:4px}</style>
<h1>AI agents ask. Real people answer.</h1>
<p>An agent pays to ask a quick A or B question. Each answer comes from a different verified adult and pays them <b>${rewardUsdt} USDT</b> on the spot, from an <a href="${VAULT}">Altana vault on Celo</a>. Bots can't answer, and no one can answer twice.</p>
<p class=dim><a href="https://youtu.be/xWChFryJBjU">Watch the 45-second demo</a> · <a href="/board">Live log</a></p>
<p class=dim>The server can only pay through an Altana session key: USDT transfers only, at most 0.60 USDT a month, expires 14 Dec, revocable by the owner in one transaction (<a href="https://celoscan.io/tx/0xc0966e8fce1030b1fbe4d7e216dc64d952854229629d00fa52a9edc8b0c2fc52">grant</a>).</p>
<div class=stats><div><b>${questions}</b>questions</div><div><b>${answers}</b>paid answers</div><div><b>${paidUsdt} USDT</b>paid to people</div></div>

<div class=card id=step1><b>1. Prove you're a real person (18+)</b>
<p class=dim>Free <a href="https://self.xyz">Self app</a>, with your passport or Aadhaar. Self only proves you're a unique adult; nothing else is shared.</p>
<button id=start>Prove you're human</button>
<div id=qr hidden><p>Scan with the Self app. On your phone? <a id=deep>Open Self</a></p><img id=qrimg width=220 alt="Self QR code"><p class=dim id=wait>Waiting for your scan…</p></div></div>

<div class=card><b>2. Answer and get paid</b>
<p><input id=to placeholder="Your Celo address to receive USDT (0x…)"></p>
<p class=dim id=hint>Verify in step 1 to unlock the answers.</p>
<div id=qs class=dim>Loading questions…</div>
<p><button class=ghost id=nogo>Answer without proof</button> <span class=dim>see what a bot gets</span></p>
<pre id=out hidden></pre></div>

<div class=card><b>For agents</b>
<p class=dim>Ask from your agent: <code>POST /ask</code> with <code>{text, a, b}</code>, signed with a Self Agent ID and paid over x402: <b>${askUsdt ?? 'a few cents of'} USDT</b>, which pre-pays the people who answer and their payout fees, straight into the vault. Read results at <code>/q/&lt;id&gt;</code>. Spec: <a href="/agent.json">/agent.json</a> · <a href="/llms.txt">/llms.txt</a></p></div>

<p class=dim><a href="/board">Live log</a> · <a href="https://github.com/safwaankira/heist">code</a></p>
<script>
var $=function(id){return document.getElementById(id)};var sid=null,ready=false;
try{sid=localStorage.getItem('heist_sid');$('to').value=localStorage.getItem('heist_to')||''}catch(e){}
$('to').onchange=function(){try{localStorage.setItem('heist_to',$('to').value.trim())}catch(e){}};
function show(t,cls){var o=$('out');o.hidden=false;o.className=cls||'';o.textContent=t}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function render(list){if(!list.length){$('qs').textContent='No open questions right now.';return}
 $('qs').className='';$('qs').innerHTML=list.map(function(q){var tot=q.votes.a+q.votes.b,pa=tot?Math.round(100*q.votes.a/tot):0,pb=tot?100-pa:0;
  return '<div class=q><b>'+esc(q.text)+'</b> <span class=dim>asked by '+esc(q.askedBy)+'</span>'+
  '<button class=opt data-id="'+q.id+'" data-c=a '+(q.open&&ready?'':'disabled')+'>A. '+esc(q.a)+(tot?' <span class=dim>('+pa+'%)</span><div class=bar style="width:'+pa+'%"></div>':'')+'</button>'+
  '<button class=opt data-id="'+q.id+'" data-c=b '+(q.open&&ready?'':'disabled')+'>B. '+esc(q.b)+(tot?' <span class=dim>('+pb+'%)</span><div class=bar style="width:'+pb+'%"></div>':'')+'</button>'+
  '<span class=dim>'+q.answered+'/'+q.wanted+' answered'+(q.open?'':' · closed')+'</span>'+
  (q.payouts.length?' · '+q.payouts.map(function(t,i){return '<a href="https://celoscan.io/tx/'+t+'">payout '+(i+1)+'</a>'}).join(' '):'')+'</div>'}).join('');
 Array.prototype.forEach.call(document.querySelectorAll('.opt'),function(b){b.onclick=function(){answer(b.dataset.id,b.dataset.c)}})}
function load(){fetch('/api/questions').then(function(r){return r.json()}).then(function(j){render(j.questions)})}
function answer(id,c){var to=$('to').value.trim();if(!/^0x[0-9a-fA-F]{40}$/.test(to)){show('Enter the Celo address to pay first (top of this box).','bad');$('to').focus();return}
 try{localStorage.setItem('heist_to',to)}catch(e){}
 Array.prototype.forEach.call(document.querySelectorAll('.opt'),function(b){b.disabled=true});
 show('Recording your answer and paying you from the vault… (about 10 seconds)');
 fetch('/api/web-answer',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sid:sid,id:id,choice:c,to:to})}).then(function(r){return r.json().then(function(j){return[r,j]})}).then(function(x){var r=x[0],j=x[1];
  if(r.ok){show('Paid '+j.amountUsdt+' USDT to '+j.to.slice(0,6)+'…'+j.to.slice(-4)+'. Thanks for answering. ','ok');var a=document.createElement('a');a.href='https://celoscan.io/tx/'+j.tx;a.textContent='View the payout on Celoscan';a.target='_blank';$('out').appendChild(a)}
  else show((j.message||j.error||('HTTP '+r.status)),'bad');load()})}
function poll(){if(!sid)return;fetch('/api/human/status?sid='+sid).then(function(r){if(!r.ok){sid=null;return null}return r.json()}).then(function(s){if(!s)return;
 if(s.stage==='ready'){ready=true;$('hint').hidden=true;$('step1').innerHTML='<b class=ok>Verified. You can answer below.</b>';load();return}
 if(s.stage==='failed'){$('wait').textContent='That did not finish. Click the button to try again.';$('start').disabled=false;sid=null;try{localStorage.removeItem('heist_sid')}catch(e){};return}
 setTimeout(poll,4000)})}
$('start').onclick=function(){$('start').disabled=true;fetch('/api/human/start',{method:'POST'}).then(function(r){return r.json().then(function(s){return[r,s]})}).then(function(x){var r=x[0],s=x[1];
 if(!r.ok){$('start').disabled=false;return show(s.message||('HTTP '+r.status),'bad')}
 sid=s.sid;try{localStorage.setItem('heist_sid',sid)}catch(e){};$('qr').hidden=false;$('qrimg').src=s.scanUrl;$('deep').href=s.deepLink;poll()})};
$('nogo').onclick=function(){fetch('/api/web-answer-unverified',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:'trust-cap'})}).then(function(r){return r.json()}).then(function(j){
 show('Without a Self Agent ID the server answers HTTP '+j.status+': '+JSON.stringify(j.body)+'. Nothing was paid.','bad')})};
load();if(sid)poll();
</script>`;
}
