const $ = id => document.getElementById(id);
const money = n => `${Number(n || 0).toFixed(2).replace('.', ',')} M€`;

const state = {
  teamId: null,
  team: null,
  round: null,
  players: [], teams: [], coaches: [], coachTeams: [], coachMarkets: [],
  rosterPlayers: [], rosterCoaches: [],
  marketType: 'players',
  session: null,
  username: '',
  admin: false,
  coachContext: []
};

function headers(){
  const token = state.session?.access_token || SUPABASE_ANON_KEY;
  return { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}
function api(path, options={}){ return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {...options, headers:{...headers(), ...(options.headers||{})}}); }
function rpc(name, body){ return api(`rpc/${name}`, {method:'POST', body:JSON.stringify(body)}); }
function escapeHtml(v){return String(v ?? '').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));}
function teamName(id){return state.teams.find(t=>String(t.id)===String(id))?.name || 'Equip desconegut';}
function coachName(c){return `${c.name||''} ${c.surname||''}`.trim();}
function fixImageError(img){ if(!img.dataset.logo&&img.dataset.ph!=='🧑‍🏫'){ img.dataset.logo='1'; img.classList.add('logo-ph'); img.src='logo.png'; return; } const ph=document.createElement('div'); ph.className='photo-placeholder'; ph.textContent=img.dataset.ph||'📷'; img.replaceWith(ph); }
function showSection(id){document.querySelectorAll('.tab').forEach(t=>{ const active=t.dataset.section===id; t.classList.toggle('active',active); if(active) t.setAttribute('aria-current','page'); else t.removeAttribute('aria-current'); }); syncMoreNav();document.querySelectorAll('.section').forEach(s=>s.classList.toggle('active',s.id===id));window.scrollTo({top:0,behavior:'smooth'}); if(id==='team'&&typeof loadHistory==='function') loadHistory(); else if(id==='market'&&state.teamId){ loadMarket(); loadMarketQuota(); }}
function setAuthMessage(msg, ok=false){ $('authMessage').textContent=msg||''; $('authMessage').className=ok?'auth-message ok':'auth-message'; }
function setAdminMessage(msg){ $('adminMessage').textContent=msg||''; const b=$('adminMessageBottom'); if(b) b.textContent=msg||''; }

async function authRequest(path, body){
  const r=await fetch(`${SUPABASE_URL}/auth/v1/${path}`,{method:'POST',headers:{apikey:SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(data.error_description || data.msg || data.message || 'No s’ha pogut completar l’operació.');
  return data;
}

async function refreshSession(){
  const rt=state.session?.refresh_token; if(!rt) return false;
  try{ const data=await authRequest('token?grant_type=refresh_token',{refresh_token:rt}); state.session=data; localStorage.setItem('fantasySession',JSON.stringify(data)); return true; }catch{ return false; }
}

async function signup(){
  const username=$('signupUsername').value.trim();
  const email=$('signupEmail').value.trim();
  const password=$('signupPassword').value;
  const passwordConfirm=$('signupPasswordConfirm')?.value || '';
  if(!username||!email||!password||!passwordConfirm) return setAuthMessage('Omple tots els camps.');
  if(password.length<6) return setAuthMessage('La contrasenya ha de tenir com a mínim 6 caràcters.');
  if(!$('acceptPrivacy')?.checked) return setAuthMessage('Cal acceptar l’avís de privacitat per crear el compte.');
  if(password!==passwordConfirm) return setAuthMessage('Les contrasenyes no coincideixen.');
  try{
    setAuthMessage('Creant el compte…');
    try{ const rc=($('signupRef')?.value||'').trim().toUpperCase(); if(rc) localStorage.setItem('refCode',rc); }catch{}
    const data=await authRequest('signup',{email,password,data:{username}});
    if(!data.access_token){
      setAuthMessage('Compte creat. Revisa el correu per confirmar-lo i després inicia sessió.',true);
      return;
    }
    state.session=data; localStorage.setItem('fantasySession',JSON.stringify(data));
    state.username=username;
    await ensureFantasyTeam();
  }catch(e){setAuthMessage(e.message);}
}

async function login(){
  const email=$('loginEmail').value.trim();
  const password=$('loginPassword').value;
  if(!email||!password) return setAuthMessage('Indica el correu i la contrasenya.');
  try{
    setAuthMessage('Iniciant sessió…');
    const data=await authRequest('token?grant_type=password',{email,password});
    state.session=data; localStorage.setItem('fantasySession',JSON.stringify(data));
    await ensureFantasyTeam();
  }catch(e){setAuthMessage(e.message);}
}

function logout(){
  state.admin=false; clearAdminHighlights(); clearPhotoPanel();
  _isClub=null;
  try{ pushDetach(); }catch(e){}
  try{ botHide(); }catch(e){}
  state.leagues=null; state.lgOpen=null; state.summary=null; state.badges=null; state.hist=null; state.histSel=null;
  state.session=null; state.teamId=null; state.team=null; state.username=''; state.market=null; state.marketQuota=null; state.roundExtras=null; state.roundExtrasLoad=null; state.histDetails=false; state.histWeek=null; state.announce=null; CD.checkedDay=null; CD.data=null; CD.progress=null; $('cdCard').style.display='none'; renderPackProgress();
  localStorage.removeItem('fantasySession');
  showAuth();
}

async function ensureFantasyTeam(){
  try{
    const username=state.username || state.session?.user?.user_metadata?.username || state.session?.user?.email?.split('@')[0] || 'Jugador';
    const r=await rpc('ensure_my_fantasy_team',{p_username:username});
    const text=await r.text(); if(!r.ok) throw new Error(text.replace(/^"|"$/g,''));
    state.teamId=Number(text);
    state.username=username;
    hideAuth();
    await loadData();
  }catch(e){setAuthMessage(e.message);}
}

function showAuth(){ $('authGate').style.display='flex'; $('appShell').style.display='none'; $('userLabel').textContent=''; }
function hideAuth(){ $('authGate').style.display='none'; $('appShell').style.display='block'; }

function marketPrice(value){
  if(value===null||value===undefined||value==='') return null;
  const cents=Math.round(Number(value)*100);
  return Number.isSafeInteger(cents)&&cents>=0 ? (cents+Math.round(cents/20))/100 : null;
}
function marketStatus(){
  const m=state.market;
  if(!m) return 'unknown';
  const cutoff=m.closes_at?Date.parse(m.closes_at):null;
  if(m.manual_closed||(cutoff!==null&&cutoff<=Date.now())) return 'closed';
  return cutoff===null||Number.isFinite(cutoff)?'open':'unknown';
}
function marketReason(type,asset,realTeamId,price){
  const isPlayer=type==='player';
  const roster=isPlayer?state.rosterPlayers:state.rosterCoaches;
  const owned=roster.some(x=>isPlayer?String(x.player_id)===String(asset.id):String(x.coach_id)===String(asset.id)&&String(x.real_team_id)===String(realTeamId));
  if(owned) return 'Ja és a la teva plantilla.';
  if(marketStatus()==='closed') return 'El mercat és tancat.';
  if(marketStatus()!=='open') return 'No s’ha pogut confirmar l’estat del mercat.';
  if(!state.round) return 'No hi ha cap jornada activa.';
  if(price===null) return 'No està disponible per fitxar.';
  if(roster.length>=(isPlayer?8:2)) return isPlayer?'Ja tens 8 jugadors.':'Ja tens 2 entrenadors.';
  if(isPlayer){
    const counts=new Map();
    roster.forEach(x=>{
      const t=state.players.find(p=>String(p.id)===String(x.player_id))?.real_team_id;
      if(t!=null) counts.set(String(t),(counts.get(String(t))||0)+1);
    });
    const same=realTeamId==null?0:counts.get(String(realTeamId))||0;
    if(same>=2) return 'Ja tens 2 jugadors d’aquest equip real.';
    if(same===1&&[...counts.entries()].some(([id,n])=>id!==String(realTeamId)&&n>=2)) return 'Ja tens una parella d’un altre equip real.';
  }
  if(state.team?.budget!=null&&Number(state.team.budget)<price) return `Et falten ${money(price-Number(state.team.budget))} de pressupost.`;
  if(state.marketQuota?.remaining===0) return 'Ja has fet els 2 fitxatges d’aquesta jornada.';
  return '';
}
function marketControl(type,asset,tid,price){
  const reason=marketReason(type,asset,tid,price);
  const key=type==='player'?`p${asset.id}`:`c${asset.id}-${tid}`;
  const data=type==='player'?`data-buy-player="${asset.id}"`:`data-buy-coach="${asset.id}" data-buy-coach-team="${tid}"`;
  const stats=type==='player'?`data-mk-stats="${asset.id}"`:`data-mk-stats="${asset.id}" data-mk-team="${tid}"`;
  const label=reason.startsWith('Ja és')?'Ja fitxat':reason==='El mercat és tancat.'?'Mercat tancat':reason?'No es pot fitxar':'Fitxar';
  return `<div class="mk-action-row"><button type="button" class="primary" ${data}${reason?` disabled aria-describedby="mk-${key}"`:''}>${label}${!reason?` · ${money(price)}`:''}</button><button type="button" class="secondary mk-stats" ${stats}>Estadístiques</button></div>${reason?`<small class="mk-reason" id="mk-${key}">${escapeHtml(reason)}</small>`:''}`;
}
function marketMetric(kind,id,tid=null){
  const key=tid===null?String(id):`${id}:${tid}`;
  const form=state.marketForm?.[kind]?.get(key);
  if($('marketSort')?.value==='recent'&&state.marketForm) return {value:form===undefined?'—':f1(form),label:'FORMA RECENT'};
  if(kind==='players') return {value:state.pts?.[id]==null?'—':f1(state.pts[id]),label:'APORTACIÓ A LA TEVA PLANTILLA'};
  return {value:'—',label:'MERCAT'};
}
function playerCard(p,inTeam=false){
  const dorsal=p.shirt_number ?? '—';
  const fxp=fxPick('p',p.id,p.photo_url);
  const photo=p.photo_url ? `<img src="${escapeHtml(fxp.src)}" alt="${escapeHtml(p.name)}" class="player-photo${fxp.cut?' is-cut':''}"${fxp.cut?` data-orig="${escapeHtml(p.photo_url)}"`:''} loading="lazy" decoding="async" onerror="fxErr(this)">` : '<img src="logo.png" alt="" class="player-photo logo-ph">';
  const roster=state.rosterPlayers.find(x=>String(x.player_id)===String(p.id));
  const isCaptain=Boolean(roster?.is_captain);
  const first=escapeHtml(p.name||''), sur=escapeHtml(p.surname||''), metric=marketMetric('players',p.id);
  const price=marketPrice(p.current_value);
  return `<article class="player-card pc2${isCaptain?' captain-card':''}" data-pid="${p.id}"><div class="player-visual${fxp.cut?' has-cut':''}">${photo}<img class="pc2-logo" src="logo.png" alt="" aria-hidden="true"><span class="pc-num"><i>#</i>${escapeHtml(String(dorsal).replace(/\.0$/,''))}</span>${isCaptain?'<span class="captain-badge">⭐ CAPITÀ</span>':''}<div class="pc2-name">${sur?`<small>${first}</small>`:''}<b>${sur||first}</b><em>${escapeHtml(teamName(p.real_team_id))}</em></div></div><div class="pc2-stats"><div class="pc2-val"><b>${inTeam?money(p.current_value):price===null?'—':money(price)}</b><small>${inTeam?'VALOR':'PREU FINAL (+5%)'}</small></div><div class="pc2-pts"><b>${metric.value}</b><small>${metric.label}</small></div></div><div class="card-actions">${inTeam?`<button class="secondary" data-captain-player="${p.id}">${isCaptain?'⭐ Capità':'Fer capità'}</button><button class="secondary" data-sell-player="${p.id}">Vendre</button>`:marketControl('player',p,p.real_team_id,price)}</div></article>`;
}
function coachCard(c,realTeamId,inTeam=false){
  const relation=state.coachTeams.find(r=>String(r.coach_id)===String(c.id)&&String(r.real_team_id)===String(realTeamId));
  const market=state.coachMarkets.find(r=>String(r.coach_id)===String(c.id)&&String(r.real_team_id)===String(realTeamId));
  const coachValue=Number(market?.current_value ?? c.current_value ?? 0);
  const price=marketPrice(market?.current_value), metric=marketMetric('coaches',c.id,realTeamId);
  if(!relation)return '';
  const coachPhoto=(c.photo_url&&c.photo_url.includes('/storage/v1/'))?c.photo_url:`entrenador-${c.id}.jpeg`;
  const fxc=fxPick('c',c.id,coachPhoto);
  const cn=String(coachName(c)||'').trim().split(/\s+/), csur=escapeHtml(cn.length>1?cn[cn.length-1]:cn[0]), cfirst=escapeHtml(cn.length>1?cn.slice(0,-1).join(' '):'');
  return `<article class="player-card pc2 pc2-coach" data-cid="${c.id}" data-ctid="${realTeamId}"><div class="player-visual${fxc.cut?' has-cut':''}"><img src="${escapeHtml(fxc.src)}" alt="${escapeHtml(coachName(c))}" class="player-photo${fxc.cut?' is-cut':''}"${fxc.cut?` data-orig="${escapeHtml(coachPhoto)}"`:''} loading="lazy" decoding="async" data-ph="🧑‍🏫" onerror="fxErr(this)"><img class="pc2-logo" src="logo.png" alt="" aria-hidden="true"><span class="pc2-role">ENTRENADOR</span><div class="pc2-name"><small>${cfirst}</small><b>${csur}</b><em>${escapeHtml(teamName(realTeamId))}</em></div></div><div class="pc2-stats"><div class="pc2-val"><b>${inTeam?money(coachValue):price===null?'—':money(price)}</b><small>${inTeam?'VALOR':'PREU FINAL (+5%)'}</small></div><div class="pc2-pts"><b>${metric.value}</b><small>${metric.label}</small></div></div><div class="card-actions">${inTeam?`<button class="secondary" data-sell-coach="${c.id}" data-sell-coach-team="${realTeamId}">Vendre</button>`:marketControl('coach',c,realTeamId,price)}</div></article>`;
}

function render(){
  const teamBudget=state.team?.budget ?? 0;
  animateMoney($('budget'),Number(teamBudget));
  $('rosterCount').textContent=`${state.rosterPlayers.length}/8`;
  $('coachCount').textContent=`${state.rosterCoaches.length}/2`;
  $('weekLabel').textContent=state.round?`Jornada ${state.round.round_number}`:'Jornada —';
  $('playerTotal').textContent=state.players.length;
  $('teamTotal').textContent=state.teams.length;
  $('homeWeek').textContent=state.round?.round_number ?? '—';
  $('resultsWeek').textContent=state.round?`Jornada ${state.round.round_number}`:'Jornada —';
  renderRanking();
  $('homeStatus').innerHTML=`<b>Supabase connectat.</b> ${state.players.length} jugadors · ${state.teams.length} equips · ${state.coaches.length} entrenadors. Equip Fantasy: ${escapeHtml(state.team?.name||'—')}.`;
  $('userLabel').textContent=state.username || state.session?.user?.email || '';
  renderTeam(); renderMarket(); renderClubs(); renderResults(); renderCoachPanel(); renderRules(); bindActions();
}
const COURT_SVG='<svg class="court-svg" viewBox="0 0 300 560" preserveAspectRatio="none" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"><text x="150" y="300" text-anchor="middle" font-size="78" font-weight="900" fill="none" stroke="#e8762c" stroke-opacity=".35" stroke-width="1.6" style="font-family:\'Barlow Condensed\',Impact,sans-serif;font-style:italic">ALELLA</text><rect x="8" y="8" width="284" height="544" rx="4"/><path d="M110 8 A40 40 0 0 0 190 8"/><rect class="key" x="100" y="400" width="100" height="152"/><circle cx="150" cy="400" r="36"/><path class="arc" d="M30 552 V490 A120 120 0 0 1 270 490 V552"/><path d="M135 540 H165"/><circle cx="150" cy="530" r="7"/></svg>';
const SLOTS=[[16,18],[50,12],[84,18],[16,51],[50,48],[84,51],[32,80],[68,80]];
const SLOTS_P=SLOTS.map(([x,y])=>{const d=(1-y/100)*1.4,k=1.3/(1.3+d*.375);return {x:50+(x-50)*k,y:(1-d*.927*k)*100,s:.35+.7*k};});
function courtOrder(){
  const ids=state.rosterPlayers.map(x=>String(x.player_id)); const lay=(state.lineup||[]).slice(0,8).map(v=>v!=null&&ids.includes(String(v))?String(v):null);
  while(lay.length<8) lay.push(null); const used=new Set(lay.filter(Boolean));
  ids.filter(i=>!used.has(i)).forEach(i=>{ const k=lay.indexOf(null); if(k>=0) lay[k]=i; }); return lay;
}
function saveLineup(){ try{localStorage.setItem('lineup_'+state.teamId,JSON.stringify(state.lineup));}catch{} rpc('save_lineup',{p_slots:state.lineup}).catch(()=>{}); }
function courtCard(p,isCap){
  const ph=p.photo_url?`<img src="${escapeHtml(p.photo_url)}" alt="${escapeHtml(p.name)}" data-ph="👤" onerror="fixImageError(this)">`:'<img src="logo.png" alt="" class="logo-ph">';
  return `<div class="pcard${isCap?' cap':''}" data-pid="${p.id}">${isCap?'<span class="cap-badge">C</span>':''}${ph}<b>${escapeHtml(p.name)}</b><small>#${escapeHtml(String(p.shirt_number??'—').replace(/\.0$/,''))} · ${money(p.current_value)}</small><small class="pts">⭐ Aporta: ${f1(state.pts?.[p.id]||0)}</small><div class="acts"><button class="secondary" data-act="cap" data-id="${p.id}" title="Fer capità">${isCap?'⭐':'☆'}</button><button class="secondary" data-act="sell" data-id="${p.id}" title="Vendre">💸</button></div></div>`;
}
function benchCard(c,realTeamId){
  const m=state.coachMarkets.find(r=>String(r.coach_id)===String(c.id)&&String(r.real_team_id)===String(realTeamId));
  const photo=(c.photo_url&&c.photo_url.includes('/storage/v1/'))?c.photo_url:`entrenador-${c.id}.jpeg`;
  return `<div class="bench-card" data-cid="${c.id}" data-ctid="${realTeamId}"><img src="${escapeHtml(photo)}" alt="${escapeHtml(coachName(c))}" data-ph="🧑‍🏫" onerror="fixImageError(this)"><div><b>${escapeHtml(coachName(c))}</b><small>🏀 ${escapeHtml(teamName(realTeamId))} · ${money(m?.current_value??c.current_value)}</small><small class="pts">⭐ Aporta: ${f1(state.coachPts?.[c.id+':'+realTeamId]||0)}</small><div><button class="secondary" data-sell-coach="${c.id}" data-sell-coach-team="${realTeamId}">💸 Vendre</button></div></div></div>`;
}
function goMarket(type){ showSection('market'); const b=document.querySelector(`.market-tab[data-market="${type}"]`); if(b) b.click(); }
function renderTeam(){
  const order=courtOrder();
  const slots=SLOTS_P.map((s,i)=>{const p=order[i]?state.players.find(x=>String(x.id)===String(order[i])):null; const r=state.rosterPlayers.find(x=>String(x.player_id)===String(order[i]));
    return `<div class="slot" data-i="${i}" style="left:${s.x}%;top:${s.y}%;--s:${s.s};--i:${i};z-index:${Math.round(s.y)+2}">${p?courtCard(p,r&&r.is_captain):'<div class="slot-empty" onclick="goMarket(\'players\')" title="Fitxar un jugador">+</div>'}</div>`;}).join('');
  $('teamPlayers').innerHTML=`<div class="court-floor">${COURT_SVG}</div>`+slots;
  const cs=state.rosterCoaches.map(x=>{const c=state.coaches.find(c=>String(c.id)===String(x.coach_id));return c?benchCard(c,x.real_team_id):'';}).join('');
  $('teamCoaches').innerHTML=cs+Array(Math.max(0,2-state.rosterCoaches.length)).fill('<div class="bench-card empty" onclick="goMarket(\'coaches\')">➕ Fitxar entrenador</div>').join('');
  const captain=state.rosterPlayers.find(x=>x.is_captain), cp=captain?state.players.find(p=>String(p.id)===String(captain.player_id)):null;
  $('captainName').textContent=cp?`${cp.name} ${cp.surname||''}`.trim():'pendent';
  { const w=$('capWarn'); if(w) w.style.display=(state.rosterPlayers.length&&!cp)?'':'none'; }
  bindActions();
}
async function loadExtras(){
  const [pt,ts,ln,cpR]=await Promise.all([rpc('get_my_player_points',{}),rpc('get_team_stats',{}),api('fantasy_lineups?select=slots&limit=1'),rpc('get_my_coach_points',{})]);
  // punts que cada jugador/entrenador ha aportat a LA TEVA plantilla (només mentre el tens)
  state.coachPts=cpR&&cpR.ok?await cpR.json().catch(()=>({})):{};
  state.pts=pt.ok?await pt.json().catch(()=>({})):{}; state.teamStats=ts.ok?await ts.json().catch(()=>({})):{};
  let lay=null; if(ln.ok){ const a=await ln.json().catch(()=>[]); lay=a[0]?.slots||null; }
  if(!lay){ try{lay=JSON.parse(localStorage.getItem('lineup_'+state.teamId)||'null');}catch{} }
  state.lineup=Array.isArray(lay)?lay:[]; renderTeam(); renderMarket(); renderClubs(); loadAnnounce(); loadTableDuty(); loadAttStats();
}
(function(){
  const court=$('teamPlayers'); if(!court) return; let d=null;
  court.addEventListener('pointerdown',e=>{ const s=e.target.closest('.slot'); if(!s||!s.querySelector('.pcard')||e.target.closest('button')) return;
    d={s,i:+s.dataset.i,x:e.clientX,y:e.clientY,on:false,t:e.pointerType};
    if(d.t!=='mouse') d.timer=setTimeout(()=>{ if(d){ d.on=true; s.classList.add('dragging'); navigator.vibrate&&navigator.vibrate(15); } },220); });
  window.addEventListener('pointermove',e=>{ if(!d) return; const dx=e.clientX-d.x, dy=e.clientY-d.y;
    if(!d.on){ const m=Math.hypot(dx,dy); if(d.t==='mouse'&&m>6){ d.on=true; d.s.classList.add('dragging'); } else if(d.t!=='mouse'&&m>10){ clearTimeout(d.timer); d=null; } return; }
    d.s.style.setProperty('--dx',dx+'px'); d.s.style.setProperty('--dy',dy+'px'); e.preventDefault(); },{passive:false});
  window.addEventListener('pointerup',e=>{ if(!d) return; clearTimeout(d.timer); const cur=d; d=null; if(!cur.on) return; window.__dragged=Date.now();
    const r=court.getBoundingClientRect(), px=(e.clientX-r.left)/r.width*100, py=(e.clientY-r.top)/r.height*100; let j=0,best=1e9;
    SLOTS_P.forEach((p,k)=>{ const dd=Math.hypot(p.x-px,p.y-py); if(dd<best){ best=dd; j=k; } });
    cur.s.classList.remove('dragging'); cur.s.style.removeProperty('--dx'); cur.s.style.removeProperty('--dy');
    if(j!==cur.i){ const o=courtOrder(); [o[cur.i],o[j]]=[o[j],o[cur.i]]; state.lineup=o; saveLineup(); renderTeam(); } });
  window.addEventListener('pointercancel',()=>{ if(d){ clearTimeout(d.timer); d.s.classList.remove('dragging'); d=null; } });
  court.addEventListener('touchmove',e=>{ if(d&&d.on) e.preventDefault(); },{passive:false});
})();
function renderMarket(){
  const head=document.querySelector('#market .section-head p');
  if(head) head.textContent='El preu final inclou el 5% de comissió. Vendre retorna el valor de mercat actual.';
  const q=($('search').value||'').toLocaleLowerCase('ca').trim(), team=$('teamFilter').value, sort=$('marketSort').value;
  const isPlayer=state.marketType==='players', kind=isPlayer?'players':'coaches';
  const byId=new Map(state.coaches.map(c=>[String(c.id),c]));
  const entries=isPlayer?state.players.map(p=>({asset:p,tid:p.real_team_id})):state.coachTeams.map(r=>({asset:byId.get(String(r.coach_id)),tid:r.real_team_id})).filter(x=>x.asset);
  const list=entries.filter(({asset,tid})=>`${asset.name} ${asset.surname||''} ${teamName(tid)}`.toLocaleLowerCase('ca').includes(q)&&(!team||String(tid)===team));
  const price=({asset,tid})=>marketPrice(isPlayer?asset.current_value:state.coachMarkets.find(m=>String(m.coach_id)===String(asset.id)&&String(m.real_team_id)===String(tid))?.current_value)??Infinity;
  const form=({asset,tid})=>state.marketForm?.[kind]?.get(isPlayer?String(asset.id):`${asset.id}:${tid}`)??-Infinity;
  const alphabetical=(a,b)=>`${a.asset.name} ${a.asset.surname||''}`.localeCompare(`${b.asset.name} ${b.asset.surname||''}`,'ca')||teamName(a.tid).localeCompare(teamName(b.tid),'ca');
  if(sort==='price') list.sort((a,b)=>price(a)-price(b)||alphabetical(a,b));
  if(sort==='recent'&&state.marketForm) list.sort((a,b)=>form(b)-form(a)||alphabetical(a,b));
  $('search').placeholder=isPlayer?'Cerca jugador…':'Cerca entrenador…';
  const quota=state.marketQuota;
  const transfers=quota?.mode==='preseason'?'Ara no s’aplica el límit de la Jornada 1':quota?.mode==='starter'?'El topall s’aplica a partir dels primers 10 fitxatges':Number.isInteger(quota?.remaining)?`${quota.remaining} de 2 fitxatges disponibles aquesta jornada`:'Màxim 2 fitxatges per jornada quan s’aplica el límit';
  $('marketInfo').textContent=`Places lliures: ${Math.max(0,8-state.rosterPlayers.length)} de jugador · ${Math.max(0,2-state.rosterCoaches.length)} d’entrenador. ${transfers}. Només una parella de jugadors del mateix equip; els entrenadors no compten.`;
  const info=$('marketFormInfo'); info.hidden=sort!=='recent';
  if(sort==='recent') info.textContent=state.marketForm?(state.marketForm.rounds===0?'Encara no hi ha cap jornada processada.':`Mitjana de punts de pista en les últimes ${state.marketForm.rounds} jornades processades amb dades. Sense dades: —.`):state.marketFormError?'No s’ha pogut carregar la forma recent. Tria un altre ordre i torna-ho a provar.':'Carregant la forma recent…';
  const key=[kind,q,team,sort].join('|'); if(state.mkKey!==key){ state.mkKey=key; state.mkLimit=24; }
  const limit=state.mkLimit||24, more=list.length-limit;
  $('marketGrid').classList.toggle('mk-compact',!!state.marketCompact);
  $('marketGrid').innerHTML=list.slice(0,limit).map(({asset,tid})=>isPlayer?playerCard(asset):coachCard(asset,tid)).join('')+(more>0?`<button type="button" class="secondary" id="mkMore">Mostra’n més (${more} més)</button>`:'')||`<div class="empty-state"><div class="empty-icon">🔎</div><h3>No hem trobat cap ${isPlayer?'jugador':'entrenador'}</h3></div>`;
  bindActions();
}
async function loadMarketForm(){
  if(state.marketFormLoading||state.marketForm) return;
  const team=state.teamId, round=state.marketFormRound;
  state.marketFormLoading=true; state.marketFormError=false; renderMarket();
  try{
    const r=await api('fantasy_rounds?select=id&order=round_number.desc&limit=12');
    if(!r.ok) throw new Error();
    const rounds=(await r.json()).map(x=>Number(x.id));
    const players=new Map(),coaches=new Map(); let count=0;
    const add=(map,id,pts)=>{const v=map.get(id)||{sum:0,n:0}; v.sum+=Number(pts||0); v.n++; map.set(id,v);};
    for(const id of rounds){
      const [p,c]=await Promise.all([api(`player_round_history?round_id=eq.${id}&select=player_id,total_points`),api(`coach_round_history?round_id=eq.${id}&select=coach_id,real_team_id,total_points`)]);
      if(!p.ok||!c.ok) throw new Error();
      const [pp,cc]=await Promise.all([p.json(),c.json()]);
      if(!pp.length&&!cc.length) continue;
      pp.forEach(x=>add(players,String(x.player_id),x.total_points)); cc.forEach(x=>add(coaches,`${x.coach_id}:${x.real_team_id}`,x.total_points));
      if(++count===3) break;
    }
    const average=m=>new Map([...m].map(([id,v])=>[id,v.sum/v.n]));
    if(team===state.teamId&&round===state.marketFormRound) state.marketForm={players:average(players),coaches:average(coaches),rounds:count};
  }catch{ state.marketFormError=true; }
  finally{ state.marketFormLoading=false; if($('marketSort').value==='recent') renderMarket(); }
}
document.addEventListener('click',e=>{
  const more=e.target.closest('#mkMore');
  if(more){ const previous=state.mkLimit||24; state.mkLimit=previous+24; renderMarket(); $('marketGrid').children[previous]?.querySelector('.mk-stats')?.focus({preventScroll:true}); return; }
  const btn=e.target.closest('[data-mk-stats]');
  if(btn) openStats(Number(btn.dataset.mkStats),btn.dataset.mkTeam?'coach':'player',btn.dataset.mkTeam?Number(btn.dataset.mkTeam):null);
});
function renderClubs(){
  const ts=state.teamStats||{};
  const cph=c=>(c.photo_url&&c.photo_url.includes('/storage/v1/'))?c.photo_url:`entrenador-${c.id}.jpeg`;
  const chip=(attrs,img,ph,name,sub)=>`<div class="chip" ${attrs}>${img?`<img src="${escapeHtml(img)}" alt="" loading="lazy" decoding="async" data-ph="${ph}" onerror="fixImageError(this)">`:`<span class="chip-ph">${ph}</span>`}<div><b>${escapeHtml(name)}</b><small>${sub}</small></div></div>`;
  $('clubsGrid').innerHTML=state.teams.map(t=>{
    const st=ts[t.id]||{}, pj=Number(st.played||0), g=Number(st.wins||0), pop=st.teams?Math.round(100*Number(st.owners||0)/Number(st.teams)):null;
    const coaches=state.coachTeams.filter(r=>String(r.real_team_id)===String(t.id)).map(r=>({c:state.coaches.find(c=>String(c.id)===String(r.coach_id)),tid:r.real_team_id})).filter(o=>o.c);
    const players=state.players.filter(p=>String(p.real_team_id)===String(t.id)).sort((a,b)=>Number(a.shirt_number||999)-Number(b.shirt_number||999));
    return `<article class="club-card">${t.photo_url?`<img class="club-photo" src="${escapeHtml(t.photo_url)}" alt="Foto de ${escapeHtml(t.name)}" loading="lazy" decoding="async" onerror="this.remove()">`:''}<div class="club-short">${escapeHtml(t.short_name||'')}</div><h3>${escapeHtml(t.name)}</h3>
    <div class="club-stats"><div><small>Partits guanyats</small><b>${g}/${pj}</b><div class="st-bar"><i style="width:${pj?Math.round(100*g/pj):0}%"></i></div></div><div><small>Popularitat</small><b>${pop===null?'—':pop+'%'}</b><div class="st-bar"><i style="width:${pop||0}%"></i></div></div></div>
    ${(()=>{ const a=(state.attRank||{})[String(t.id)]; if(!a) return ''; const n=Object.keys(state.attRank).length; return a.scans>0?`<div class="club-att" style="margin:8px 0 2px;font-size:.92rem">🏟️ Afició: <b>${a.pos}${a.pos===1?'r':a.pos===2?'n':a.pos===3?'r':a.pos===4?'t':'è'}</b> de ${n} · ${a.scans} ${a.scans===1?'partit':'partits'}</div>`:`<div class="club-att" style="margin:8px 0 2px;font-size:.92rem">🏟️ Afició: <b>—</b> · encara cap partit</div>`; })()}
    <div class="club-sec">🧑‍🏫 Entrenadors</div><div class="chips">${coaches.map(o=>chip(`data-cid="${o.c.id}" data-ctid="${o.tid}"`,cph(o.c),'🧑‍🏫',coachName(o.c),'Entrenador')).join('')||'<small>Sense entrenadors</small>'}</div>
    <div class="club-sec">🏀 Jugadors (${players.length})</div><div class="chips">${players.map(p=>chip(`data-pid="${p.id}"`,p.photo_url||'logo.png','👤',`${p.name} ${p.surname||''}`.trim(),'#'+String(p.shirt_number??'—').replace(/\.0$/,''))).join('')||'<small>Sense jugadors</small>'}</div></article>`;
  }).join('');
}
function renderResults(){
  if(!state.round){$('resultsList').innerHTML='<div class="empty-state">No hi ha jornada activa.</div>';return;}
  api(`team_round_results?round_id=eq.${state.round.id}&select=real_team_id,result&order=real_team_id`).then(async r=>{if(!r.ok)throw new Error(await r.text());const rows=await r.json();$('resultsList').innerHTML=rows.length?rows.map(x=>`<div class="match"><div><b>${escapeHtml(teamName(x.real_team_id))}</b></div><strong>${x.result==='win'?'🟢 Victòria':'🔴 Derrota'}</strong></div>`).join(''):'<div class="empty-state"><div class="empty-icon">🏀</div><h3>Encara no hi ha resultats</h3></div>';}).catch(e=>{$('resultsList').innerHTML=`<div class="empty-state">No s'han pogut carregar els resultats.<br><small>${escapeHtml(e.message)}</small></div>`;});
}
document.querySelectorAll('.rk-tab').forEach(t=>t.addEventListener('click',()=>{
  const v=t.dataset.rk;
  document.querySelectorAll('.rk-tab').forEach(x=>x.classList.toggle('active',x===t));
  $('rkFantasy').style.display=v==='fantasy'?'':'none'; $('rkTeams').style.display=v==='teams'?'':'none'; if($('rkLeagues')) $('rkLeagues').style.display=v==='leagues'?'':'none';
  $('rkSub').textContent=({fantasy:'Punts acumulats de tots els equips Fantasy.',teams:'Quants partits han anat a veure les persones de cada equip del club.',leagues:'Classificacions privades per jugar amb la família i els amics.'})[v]||'';
  if(v==='teams') renderTeamAtt(); if(v==='leagues') loadLeagues();
}));
async function renderTeamAtt(){
  const box=$('teamAttList'); if(!box) return;
  try{
    const r=await rpc('get_attendance_team_ranking',{}); const t=await r.text(); if(!r.ok) throw new Error(t.slice(0,140));
    const rows=JSON.parse(t||'[]'), max=Math.max(1,...rows.map(x=>Number(x.scans)));
    state.attRank=Object.fromEntries(rows.map(x=>[String(x.real_team_id),{scans:Number(x.scans),pos:1+rows.filter(y=>Number(y.scans)>Number(x.scans)).length}]));
    try{ renderClubs(); }catch{}
    box.innerHTML=rows.some(x=>Number(x.scans)>0)?rows.map((x,i)=>`<div class="ranking-row${i<3&&Number(x.scans)>0?' top'+(i+1):''}" style="--i:${i}"><span class="ranking-pos">${Number(x.scans)>0?(['🥇','🥈','🥉'][i]||i+1):'·'}</span><div class="ranking-name"><b>${escapeHtml(x.team_name)}</b><small>${x.people} ${Number(x.people)===1?'persona':'persones'}${Number(x.players)?` · ${(Number(x.scans)/Number(x.players)).toFixed(1).replace('.',',')} per jugador`:''}</small></div><strong>${x.scans} ${Number(x.scans)===1?'partit':'partits'}</strong></div>`).join(''):'<div class="empty-state">Encara no hi ha cap assistència registrada. Escaneja el QR d’un partit!</div>';
  }catch(e){ box.innerHTML=`<div class="empty-state">No s’ha pogut carregar l’afició per equips.<br><small>${escapeHtml(e.message)}</small></div>`; }
}
async function renderRanking(){
  renderTeamAtt();
  const box=$('rankingList'); if(!box)return;
  try{
    const r=await rpc('get_fantasy_classification',{}); const txt=await r.text(); if(!r.ok)throw new Error(txt.replace(/^"|"$/g,''));
    const rows=JSON.parse(txt||'[]'); await loadAvatars();
    const isMine=x=>String(x.fantasy_team_id)===String(state.teamId), fmt=v=>Number(v||0).toFixed(1).replace('.',','), ord=n=>({1:'1r',2:'2n',3:'3r',4:'4t'}[n]||n+'è');
    const me=$('rankingMe'), idx=rows.findIndex(isMine);
    ['myPoints','myPoints2'].forEach(k=>{ const el=$(k); if(el) polishCount(el,idx>=0?Number(rows[idx].total_points||0):0,fmt); });
    { const hp=$('heroPos'); if(hp) hp.textContent=idx>=0?ord(idx+1):'—'; polishRankMove(idx>=0?idx+1:0); }
    if(me){ if(idx<0) me.innerHTML=''; else { const pts=Number(rows[idx].total_points||0); const extra=idx>0?` · a ${fmt(Number(rows[idx-1].total_points)-pts)} pts de la posició anterior`:(rows.length>1?` · ${fmt(pts-Number(rows[1].total_points))} pts d’avantatge`:''); me.innerHTML=`<span class="me-pos">${ord(idx+1)}</span><button type="button" class="av-btnwrap" data-avopen aria-label="Foto de perfil">${avHtml(rows[idx].fantasy_team_id,rows[idx].team_name,'av-md')}</button><div><b>La teva posició</b><small>${idx+1} de ${rows.length} · ${fmt(pts)} pts${extra}</small></div>`; } }
    const rowH=(x,i)=>`<div class="ranking-row${i<3?' top'+(i+1):''}${isMine(x)?' mine':''}" style="--i:${i}"><span class="ranking-pos">${['🥇','🥈','🥉'][i]||i+1}</span>${avHtml(x.fantasy_team_id,x.team_name,'av-sm')}<div class="ranking-name"><b>${escapeHtml(x.team_name||'Equip Fantasy')}</b>${isMine(x)?'<span class="me-badge">TU</span>':''}<small>${money(x.budget)} disponibles</small></div><strong>${Number(x.total_points||0).toFixed(1).replace('.',',')} pts</strong></div>`;
    const podH=(x,i)=>{ const nm=x.team_name||'Equip Fantasy', H=[132,96,84][i], N=['1','2','3'][i];
      const icon=i===0?'<svg viewBox="0 0 64 70" aria-hidden="true"><defs><linearGradient id="pgG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset="1" stop-color="#d49a12"/></linearGradient></defs><path d="M14 6h36v18c0 11-8 19-18 19S14 35 14 24z" fill="url(#pgG)" stroke="#a8730a" stroke-width="2"/><path d="M14 10H5c0 12 4 19 12 21M50 10h9c0 12-4 19-12 21" fill="none" stroke="#e0aa22" stroke-width="4" stroke-linecap="round"/><rect x="28" y="43" width="8" height="10" fill="#c98f10"/><path d="M18 62h28l-3-9H21z" fill="url(#pgG)" stroke="#a8730a" stroke-width="2"/><circle cx="32" cy="22" r="8" fill="#f6c844" stroke="#a8730a" stroke-width="1.5"/><text x="32" y="26" text-anchor="middle" font-size="11" font-weight="900" fill="#8a5c06">1</text></svg>'
        :`<svg viewBox="0 0 48 60" aria-hidden="true"><defs><linearGradient id="pgM${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${i===1?'#f4f6f7':'#e8b184'}"/><stop offset="1" stop-color="${i===1?'#9aa3a8':'#a8693a'}"/></linearGradient></defs><path d="M13 0h8l5 16-6 3z" fill="#d83a3a"/><path d="M27 0h8l-7 19-6-3z" fill="#2a56c6"/><path d="M21 0h6l-1 16-2 2-2-2z" fill="#fff"/><circle cx="24" cy="38" r="17" fill="url(#pgM${i})" stroke="${i===1?'#8d969b':'#8a5128'}" stroke-width="2"/><text x="24" y="45" text-anchor="middle" font-size="20" font-weight="900" fill="#fff" stroke="${i===1?'#8d969b':'#8a5128'}" stroke-width=".7">${N}</text></svg>`;
      const blk=`<svg class="pm-svg" viewBox="0 0 120 ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="M2 9L118 3l-2 13-110 4z" fill="#e8762c"/><path d="M8 20L5 ${H-5}M113 16l3 ${H-21}" stroke="#e8762c" stroke-width="4" stroke-linecap="round" fill="none" vector-effect="non-scaling-stroke"/><path d="M-2 ${H-3}L122 ${H-6}" stroke="#e8762c" stroke-width="4" stroke-linecap="round" fill="none" vector-effect="non-scaling-stroke"/></svg>`;
      return `<div class="pm pm${i+1}${isMine(x)?' mine':''}"><div class="pm-up"><span class="pm-ic">${icon}</span><div class="pm-blk" style="height:${H}px">${blk}<b class="pm-n">${N}</b></div></div><div class="pm-dn">${avHtml(x.fantasy_team_id,nm,'av-pod')}<span class="pm-name">${escapeHtml(nm)}</span>${isMine(x)?'<span class="pm-me">TU</span>':''}<span class="pm-pts">${fmt(x.total_points)} pts</span></div></div>`; };
    if(!rows.length) box.innerHTML='<div class="empty-state"><h3>Encara no hi ha equips classificats</h3></div>';
    else if(rows.length>=3){ const top=rows.slice(0,3); box.innerHTML=`<div class="pdm"><div class="pdm-title"><span>General de la lliga Fantasy</span></div><div class="pdm-stage">${podH(top[1],1)}${podH(top[0],0)}${podH(top[2],2)}</div></div>`+rows.slice(3).map((x,k)=>rowH(x,k+3)).join(''); }
    else box.innerHTML=rows.map(rowH).join('');
  }catch(e){box.innerHTML=`<div class="empty-state">No s'ha pogut carregar la classificació.<br><small>${escapeHtml(e.message)}</small></div>`;}
}
const HL_PTS=[7,5,3], HL_MEDAL=['🥇','🥈','🥉'];
function renderCoachPanel(){
  const section=$('coachPanel');
  if(!section)return;
  if(!state.coachContext.length){
    section.style.display='none';
    return;
  }
  section.style.display='';
  state.hlSel=state.hlSel||{};
  $('coachPanelSubtitle').textContent=`Hola ${state.coachContext[0].coach_name}. Registra el resultat del partit i, després, marca els jugadors que han jugat (només ells sumen punts; en pots afegir d’altres equips) i tria fins a 3 destacats per ordre d’importància: el 1r suma +7 punts, el 2n +5 i el 3r +3.`;
  $('coachPanelGrid').innerHTML=state.coachContext.map(ctx=>{
    const tid=String(ctx.real_team_id);
    if(!state.hlSel[tid]) state.hlSel[tid]=(ctx.highlighted_player_ids||[]).map(String);
    const sel=state.hlSel[tid];
    const own=state.players.filter(p=>String(p.real_team_id)===tid&&p.is_active!==false).sort((a,b)=>Number(a.shirt_number||999)-Number(b.shirt_number||999));
    state.rsSel=state.rsSel||{};
    const rsSaved=(ctx.roster_player_ids||[]).length>0;
    if(!state.rsSel[tid]) state.rsSel[tid]=(rsSaved?ctx.roster_player_ids:own.map(p=>p.id)).map(String);
    const rs=state.rsSel[tid];
    const players=rsSaved?ctx.roster_player_ids.map(id=>state.players.find(p=>String(p.id)===String(id))).filter(Boolean):own;
    const guests=rs.map(id=>state.players.find(p=>String(p.id)===id)).filter(p=>p&&String(p.real_team_id)!==tid);
    const rsChip=(p,g)=>`<button type="button" class="rs-chip${rs.includes(String(p.id))?' on':''}" data-rs-pick="${p.id}" data-rs-team="${tid}"><b>#${escapeHtml(String(p.shirt_number ?? '—').replace(/\.0$/,''))}</b> ${escapeHtml(p.name)} ${escapeHtml(p.surname||'')}${g?` <small>(${escapeHtml(teamName(p.real_team_id))})</small>`:''}</button>`;
    const addOpts=state.teams.filter(t=>String(t.id)!==tid).map(t=>{ const ps=state.players.filter(p=>String(p.real_team_id)===String(t.id)&&p.is_active!==false&&!rs.includes(String(p.id))).sort((a,b)=>String(a.surname||a.name).localeCompare(String(b.surname||b.name),'ca')); return ps.length?`<optgroup label="${escapeHtml(t.name)}">${ps.map(p=>`<option value="${p.id}">${escapeHtml(p.name)} ${escapeHtml(p.surname||'')}</option>`).join('')}</optgroup>`:''; }).join('');
    const rosterHtml=`<div class="rs-box"><b>👥 Qui ha jugat el partit?</b><p class="muted" style="margin:.2rem 0 .5rem">Només els jugadors marcats sumaran punts. Toca per treure els que no han jugat.${''}</p><div class="rs-list">${own.map(p=>rsChip(p,false)).join('')}${guests.map(p=>rsChip(p,true)).join('')}</div><select class="rs-add" data-rs-add="${tid}"><option value="">➕ Afegir un jugador d’un altre equip…</option>${addOpts}</select><button class="primary" data-rs-save="${tid}" ${rs.length?'':'disabled'}>Desar jugadors que han jugat (${rs.length})</button><small class="muted" style="display:block;margin-top:4px">${rsSaved?'✅ Llista desada.':'⚠️ Encara no desada: mentre no la desis, sumaran tots els jugadors de l’equip.'}</small></div>`;
    const saved=(ctx.highlighted_player_ids||[]).length;
    return `<article class="coach-team-panel card">
      <div class="coach-team-header"><div><span class="coach-label">EQUIP</span><h3>${escapeHtml(ctx.real_team_name)}</h3><p>${ctx.result==='win'?'🟢 Victòria':ctx.result==='loss'?'🔴 Derrota':'⏳ Resultat pendent'} · Jornada ${ctx.round_number}</p></div><div class="pill">${saved?`⭐ ${saved} destacat${saved>1?'s':''} desat${saved>1?'s':''}`:'Sense destacats'}</div></div>
      <div class="coach-result"><b>Resultat del partit</b><div class="coach-result-btns"><button type="button" class="res-win${ctx.result==='win'?' on':''}" data-res="win" data-res-team="${tid}">🟢 Victòria</button><button type="button" class="res-loss${ctx.result==='loss'?' on':''}" data-res="loss" data-res-team="${tid}">🔴 Derrota</button>${ctx.result?`<button type="button" class="res-clear" data-res="clear" data-res-team="${tid}">Esborrar</button>`:''}</div><small>Es pot canviar fins que l’administrador processi la jornada.</small></div>
      ${ctx.result ? `${rosterHtml}<b style="display:block;margin:.8rem 0 .3rem">⭐ Destacats</b><div class="coach-player-list">${players.map(p=>{
        const k=sel.indexOf(String(p.id));
        return `<button class="coach-player-option${k>=0?' selected':''}" data-hl-pick="${p.id}" data-hl-team="${tid}"><span class="coach-player-main"><b>#${escapeHtml(String(p.shirt_number ?? '—').replace(/\.0$/,''))}</b><span>${escapeHtml(p.name)} ${escapeHtml(p.surname||'')}</span></span><span>${k>=0?`${HL_MEDAL[k]} ${k+1}r · +${HL_PTS[k]}`:'Seleccionar'}</span></button>`;
      }).join('')}</div>
      <p class="muted" style="margin:.6rem 0 .3rem">Toca els jugadors per ordre: el primer que triïs és el més important. Torna a tocar-ne un per treure’l.</p>
      <button class="primary" data-hl-save="${tid}" ${sel.length?'':'disabled'}>Desar destacats (${sel.length}/3)</button>` : `<div class="notice">Registra el resultat del partit (victòria o derrota) i podràs seleccionar els jugadors destacats.</div>`}
    </article>`;
  }).join('');
  document.querySelectorAll('[data-hl-pick]').forEach(b=>b.onclick=()=>{
    const tid=b.dataset.hlTeam, id=b.dataset.hlPick, sel=state.hlSel[tid]||(state.hlSel[tid]=[]);
    const k=sel.indexOf(id);
    if(k>=0) sel.splice(k,1); else if(sel.length<3) sel.push(id); else { alert('Només pots triar 3 jugadors. Treu-ne un primer.'); return; }
    renderCoachPanel();
  });
  document.querySelectorAll('[data-hl-save]').forEach(b=>b.onclick=()=>saveHighlights(b.dataset.hlSave));
  document.querySelectorAll('[data-rs-pick]').forEach(b=>b.onclick=()=>{ const t=b.dataset.rsTeam, id=b.dataset.rsPick, a=state.rsSel[t]; const k=a.indexOf(id); if(k>=0) a.splice(k,1); else a.push(id); renderCoachPanel(); });
  document.querySelectorAll('[data-rs-add]').forEach(sel=>sel.onchange=()=>{ if(!sel.value) return; const a=state.rsSel[sel.dataset.rsAdd]; if(!a.includes(sel.value)) a.push(sel.value); renderCoachPanel(); });
  document.querySelectorAll('[data-rs-save]').forEach(b=>b.onclick=()=>saveRoster(b.dataset.rsSave));
  document.querySelectorAll('[data-res]').forEach(b=>b.onclick=()=>saveResult(b.dataset.resTeam,b.dataset.res));
}
async function saveResult(teamId,kind){
  const ctx=state.coachContext.find(c=>String(c.real_team_id)===String(teamId)); if(!ctx) return;
  const label=kind==='win'?'VICTÒRIA':kind==='loss'?'DERROTA':null;
  const q=label?`Registrar ${label} per a ${ctx.real_team_name} a la jornada ${ctx.round_number}?\n\nEs pot canviar fins que l’administrador processi la jornada.`:`Esborrar el resultat de ${ctx.real_team_name}? També s’esborraran els destacats d’aquesta jornada.`;
  if(!confirm(q)) return;
  try{
    const r=await rpc('set_team_round_result',{p_real_team_id:Number(teamId),p_result:kind==='clear'?null:kind});
    const text=await r.text();
    if(!r.ok){ let m=text; try{ m=JSON.parse(text).message||text; }catch{} throw new Error(m.replace(/^"|"$/g,'')); }
    if(kind==='clear') delete state.hlSel[String(teamId)];
    alert(kind==='clear'?'Resultat esborrat.':'✅ Resultat guardat. Ara pots triar els destacats.');
    await loadData();
    showSection('coachPanel');
  }catch(e){ alert('⚠️ '+(e.message||e)+(/function|schema/i.test(String(e.message))?' (l’administrador ha d’executar el pas 51).':'')); }
}

function renderRules(){ $('budgetRule').textContent='💰 120 M€'; }

function bindActions(){
  document.querySelectorAll('[data-buy-player]').forEach(b=>b.onclick=()=>buyPlayer(Number(b.dataset.buyPlayer)));
  document.querySelectorAll('[data-captain-player]').forEach(b=>b.onclick=()=>setCaptain(Number(b.dataset.captainPlayer)));
  document.querySelectorAll('[data-sell-player]').forEach(b=>b.onclick=()=>sellPlayer(Number(b.dataset.sellPlayer)));
  document.querySelectorAll('[data-buy-coach]').forEach(b=>b.onclick=()=>buyCoach(Number(b.dataset.buyCoach),Number(b.dataset.buyCoachTeam)));
  document.querySelectorAll('[data-sell-coach]').forEach(b=>b.onclick=()=>sellCoach(Number(b.dataset.sellCoach),Number(b.dataset.sellCoachTeam)));
  document.querySelectorAll('[data-act],[data-captain-player],[data-sell-player],[data-sell-coach]').forEach(b=>{ b.disabled=marketStatus()!=='open'; });
}
async function buyPlayer(id){const p=state.players.find(x=>Number(x.id)===id);if(!p)return;const price=marketPrice(p.current_value);const reason=marketReason('player',p,p.real_team_id,price);if(reason)return alert(reason);if(!confirm(`Fitxar ${p.name} ${p.surname} per ${money(price)} (comissió inclosa)?`))return;await runRpc('buy_fantasy_asset',{p_fantasy_team_id:state.teamId,p_player_id:id,p_coach_id:null,p_coach_real_team_id:null,p_round_id:state.round?.id||null},'Jugador fitxat correctament.');}
async function buyCoach(id,teamId){const c=state.coaches.find(x=>Number(x.id)===id);if(!c)return;const market=state.coachMarkets.find(x=>Number(x.coach_id)===id&&Number(x.real_team_id)===teamId);const price=marketPrice(market?.current_value);const reason=marketReason('coach',c,teamId,price);if(reason)return alert(reason);if(!confirm(`Fitxar ${coachName(c)} · ${teamName(teamId)} per ${money(price)} (comissió inclosa)?`))return;await runRpc('buy_fantasy_asset',{p_fantasy_team_id:state.teamId,p_player_id:null,p_coach_id:id,p_coach_real_team_id:teamId,p_round_id:state.round?.id||null},'Entrenador fitxat correctament.');}
async function sellPlayer(id){if(marketStatus()!=='open')return;if(!confirm('Vols vendre aquest jugador pel seu valor de mercat actual?'))return;await runRpc('sell_fantasy_asset',{p_fantasy_team_id:state.teamId,p_player_id:id,p_coach_id:null,p_coach_real_team_id:null,p_round_id:state.round?.id||null},'Jugador venut correctament.');}
async function setCaptain(id){if(marketStatus()!=='open')return;const p=state.players.find(x=>Number(x.id)===id);if(!p)return;if(state.rosterPlayers.find(x=>Number(x.player_id)===id)?.is_captain){return;}if(!confirm(`Fer ${p.name} ${p.surname||''} capità?`))return;await runRpc('set_fantasy_captain',{p_fantasy_team_id:state.teamId,p_player_id:id},'Capità actualitzat correctament.');}
async function sellCoach(id,teamId){if(marketStatus()!=='open')return;if(!confirm(`Vols vendre ${coachName(state.coaches.find(c=>Number(c.id)===id))} · ${teamName(teamId)}?`))return;await runRpc('sell_fantasy_asset',{p_fantasy_team_id:state.teamId,p_player_id:null,p_coach_id:id,p_coach_real_team_id:teamId,p_round_id:state.round?.id||null},'Entrenador venut correctament.');}
async function saveRoster(teamId){
  const ids=(state.rsSel?.[String(teamId)]||[]).map(Number); if(!ids.length) return;
  const ctx=state.coachContext.find(c=>String(c.real_team_id)===String(teamId))||{};
  const hl=(ctx.highlighted_player_ids||[]).length;
  if(!confirm(`Desar la llista de jugadors que han jugat (${ids.length})?\n\nNomés ells sumaran punts.${hl?'\nEls destacats que no hagin jugat es treuran.':''}`)) return;
  try{
    const r=await rpc('set_team_round_roster',{p_real_team_id:Number(teamId),p_player_ids:ids});
    const text=await r.text();
    if(!r.ok){ let m=text; try{ m=JSON.parse(text).message||text; }catch{} throw new Error(m.replace(/^"|"$/g,'')); }
    alert('✅ Llista desada. Ara pots triar els destacats entre els que han jugat.');
    delete state.rsSel[String(teamId)]; delete state.hlSel[String(teamId)];
    await loadData(); showSection('coachPanel');
  }catch(e){ alert('⚠️ '+(e.message||e)+(/function|schema/i.test(String(e.message))?' (l’administrador ha d’executar el pas 55).':'')); }
}
async function saveHighlights(teamId){
  const ids=(state.hlSel?.[String(teamId)]||[]).map(Number);
  if(!ids.length) return;
  const names=ids.map((id,k)=>{ const p=state.players.find(x=>Number(x.id)===id); return `${HL_MEDAL[k]} ${p?p.name+' '+(p.surname||''):id} (+${HL_PTS[k]})`; }).join('\n');
  if(!confirm(`Desar aquests destacats?\n\n${names}`)) return;
  try{
    const r=await rpc('set_team_round_highlights',{p_real_team_id:Number(teamId),p_player_ids:ids});
    const text=await r.text();
    if(!r.ok)throw new Error(text.replace(/^"|"$/g,''));
    alert('✅ Destacats guardats.');
    delete state.hlSel[String(teamId)];
    await loadData();
    showSection('coachPanel');
  }catch(e){alert(`⚠️ ${e.message}`);}
}

async function loadCoachContext(){
  try{
    // Carreguem el context directament des de les taules per evitar dependre
    // d'una versió concreta de la funció RPC.
    const cpR=await api(`coach_profiles?select=coach_id&user_id=eq.${encodeURIComponent(state.session?.user?.id||'')}&limit=1`);
    if(!cpR.ok) throw new Error(await cpR.text());
    const cps=await cpR.json();
    const coachId=cps[0]?.coach_id, club=await isClubAccount();
    if(!coachId&&!club){ state.coachContext=[]; const tab=document.querySelector('.coach-tab'); if(tab) tab.style.display='none'; return; }

    const [ctR,roundR]=await Promise.all([
      club?Promise.resolve({ok:true,json:async()=>state.teams.map(t=>({real_team_id:t.id}))}):api(`coach_teams?coach_id=eq.${coachId}&select=real_team_id`),
      api('fantasy_rounds?is_active=eq.true&select=id,round_number&order=round_number.desc&limit=1')
    ]);
    if(!ctR.ok) throw new Error(await ctR.text());
    if(!roundR.ok) throw new Error(await roundR.text());
    const coachTeams=await ctR.json();
    const round=(await roundR.json())[0];
    if(!round){ state.coachContext=[]; const tab=document.querySelector('.coach-tab'); if(tab) tab.style.display='none'; return; }

    const ids=coachTeams.map(x=>Number(x.real_team_id)).filter(Number.isFinite);
    if(!ids.length){ state.coachContext=[]; const tab=document.querySelector('.coach-tab'); if(tab) tab.style.display='none'; return; }
    const idList=ids.join(',');
    const [teamsR,resR,highR,coachR]=await Promise.all([
      api(`real_teams?id=in.(${idList})&select=id,name`),
      api(`team_round_results?round_id=eq.${round.id}&real_team_id=in.(${idList})&select=real_team_id,result`),
      api(`team_round_highlights?round_id=eq.${round.id}&real_team_id=in.(${idList})&select=real_team_id,player_id,pos&order=pos`),
      club?Promise.resolve({ok:true,json:async()=>[{name:'Club Bàsquet',surname:'Alella'}]}):api(`coaches?id=eq.${coachId}&select=name,surname&limit=1`)
    ]);
    for(const r of [teamsR,resR,highR,coachR]) if(!r.ok) throw new Error(await r.text());
    const teams=await teamsR.json(), results=await resR.json(), highlights=await highR.json(), coaches=await coachR.json();
    let roster=[]; try{ const rsR=await api(`team_round_roster?round_id=eq.${round.id}&real_team_id=in.(${idList})&select=real_team_id,player_id`); if(rsR.ok) roster=await rsR.json(); }catch{}
    const rosterByTeam={}; roster.forEach(x=>{ (rosterByTeam[String(x.real_team_id)]=rosterByTeam[String(x.real_team_id)]||[]).push(x.player_id); });
    const resultByTeam=Object.fromEntries(results.map(x=>[String(x.real_team_id),x.result]));
    const highlightByTeam={}; highlights.slice().sort((a,b)=>(a.pos||1)-(b.pos||1)).forEach(x=>{ (highlightByTeam[String(x.real_team_id)]=highlightByTeam[String(x.real_team_id)]||[]).push(x.player_id); });
    const teamById=Object.fromEntries(teams.map(x=>[String(x.id),x.name]));
    const coach=coaches[0];
    state.coachContext=ids.map(id=>({
      coach_name: coach ? `${coach.name||''} ${coach.surname||''}`.trim() : 'Entrenador',
      real_team_id:id,
      real_team_name:teamById[String(id)]||teamName(id),
      result:resultByTeam[String(id)]||null,
      round_number:round.round_number,
      highlighted_player_ids:highlightByTeam[String(id)]||[],
      roster_player_ids:rosterByTeam[String(id)]||[]
    }));
    const tab=document.querySelector('.coach-tab'); if(tab) tab.style.display='inline-flex';
  }catch(e){
    console.error('Coach context:',e);
    state.coachContext=[];
    const tab=document.querySelector('.coach-tab'); if(tab) tab.style.display='none';
  }
}

async function runRpc(name,body,success){try{const r=await rpc(name,body);const text=await r.text();if(!r.ok)throw new Error(text.replace(/^"|"$/g,''));alert(`✅ ${success}`);await loadData();showSection('team');}catch(e){console.error(e);alert(`⚠️ ${e.message}`);}}

async function loadData(){
  try{
    const [roundsR,teamsR,playersR,coachesR,coachTeamsR,coachMarketsR,teamR,ftpR,ftcR]=await Promise.all([
      api('fantasy_rounds?is_active=eq.true&select=*&order=round_number.desc&limit=1'),
      api('real_teams?select=*&order=id'), api('players?is_active=eq.true&select=*'), api('coaches?is_active=eq.true&select=*'), api('coach_teams?select=*'), api('coach_team_market?select=*&order=coach_id,real_team_id'),
      api(`fantasy_teams?id=eq.${state.teamId}&select=*`), api(`fantasy_team_players?fantasy_team_id=eq.${state.teamId}&select=*`), api(`fantasy_team_coaches?fantasy_team_id=eq.${state.teamId}&select=*`)
    ]);
    for(const [r,label] of [[roundsR,'jornada'],[teamsR,'equips'],[playersR,'jugadors'],[coachesR,'entrenadors'],[coachTeamsR,'relacions'],[coachMarketsR,'mercat entrenadors'],[teamR,'equip Fantasy'],[ftpR,'plantilla'],[ftcR,'entrenadors Fantasy']])if(!r.ok)throw new Error(`${label}: ${await r.text()}`);
    state.round=(await roundsR.json())[0]||null; if(state.marketFormRound!==state.round?.id){ state.marketForm=null; state.marketFormRound=state.round?.id; } state.teams=await teamsR.json(); state.players=await playersR.json(); state.coaches=await coachesR.json(); state.coachTeams=await coachTeamsR.json(); state.coachMarkets=await coachMarketsR.json(); state.team=(await teamR.json())[0]||null; state.rosterPlayers=await ftpR.json(); state.rosterCoaches=await ftcR.json();
    await loadCoachContext(); await loadFx();
    if(!state.team) throw new Error('No s’ha trobat l’equip Fantasy de l’usuari.');
    $('teamFilter').innerHTML='<option value="">Tots els equips</option>'+state.teams.map(t=>`<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('');
    $('connectionStatus').textContent=`Supabase · Jornada ${state.round?.round_number??'—'}`; state.marketQuota=null; render(); loadMarket(); loadMarketQuota(); if($('marketSort').value==='recent') loadMarketForm(); loadHomeMatches(); loadExtras(); maybeTour(); redeemPending(); initPush(); loadMissions(); loadPredictions(); loadReferral(); redeemRef(); redeemLeague(); loadSummary(); loadBadges(); loadHistory(true); initMinigames(); initCards(); initBot(); renderInstall(); renderInstall();
  }catch(e){console.error(e);$('connectionStatus').textContent='Error de connexió';$('homeStatus').innerHTML=`⚠️ <b>No s'han pogut carregar les dades.</b><br><small>${escapeHtml(e.message)}</small>`;}
}

async function adminReset(){
  if($('adminPinInput').value!=='1234') return setAdminMessage('PIN incorrecte.');
  state.admin=true; $('adminPinCard').style.display='none'; $('adminPanel').style.display='block'; setAdminMessage('Administrador actiu.');
  await loadAdminData(); loadManage();
}
async function loadAdminData(){
  if(!state.admin)return;
  if($('adminHighlights')?.open) loadAdminHighlightHistory();
  $('adminRoundLabel').textContent=state.round?`Jornada ${state.round.round_number}`:'—';
  $('adminResults').innerHTML=state.teams.map(t=>`<div class="admin-result-row"><span>${escapeHtml(t.name)}</span><select data-admin-team="${t.id}"><option value="win">Victòria</option><option value="loss">Derrota</option><option value="">Sense resultat</option></select></div>`).join('');
  if(state.round){const r=await api(`team_round_results?round_id=eq.${state.round.id}&select=real_team_id,result`);const rows=r.ok?await r.json():[];const map=new Map(rows.map(x=>[String(x.real_team_id),x.result]));document.querySelectorAll('[data-admin-team]').forEach(s=>s.value=map.get(s.dataset.adminTeam)||'');}
}
// La selecció del cos tècnic pot canviar abans de processar la jornada.
// L'historial de puntuació és la font dels destacats definitius.
let highlightReadId=0, highlightCopyText='';
function clearAdminHighlights(){
  highlightReadId++; highlightCopyText='';
  const panel=$('adminHighlights'); if(!panel) return;
  panel.open=false;
  $('adminHighlightsRound').replaceChildren();
  $('adminHighlightsRound').disabled=true;
  $('adminHighlightsCopy').disabled=true;
  $('adminHighlightsStatus').textContent='';
  $('adminHighlightsList').replaceChildren();
}
function initAdminHighlights(){
  const panel=$('adminHighlights'); if(!panel) return;
  panel.addEventListener('toggle',()=>{ if(panel.open) loadAdminHighlightHistory(); });
  $('adminHighlightsRound').onchange=()=>loadAdminHighlightHistory(false);
  $('adminHighlightsRefresh').onclick=()=>loadAdminHighlightHistory();
  $('adminHighlightsCopy').onclick=async()=>{
    if(!state.admin||!state.session||!highlightCopyText) return;
    const id=highlightReadId, status=$('adminHighlightsStatus');
    try{
      await navigator.clipboard.writeText(highlightCopyText);
      if(id===highlightReadId) status.textContent='Text copiat. Ja el pots enganxar a Instagram.';
    }catch{
      if(id===highlightReadId) status.textContent='No s’ha pogut copiar el text. Pots seleccionar els noms de la llista i copiar-los manualment.';
    }
  };
}
async function readAdminHighlightPages(path, isCurrent){
  const rows=[], limit=200;
  for(let offset=0; isCurrent(); offset+=limit){
    const response=await api(`${path}&limit=${limit}&offset=${offset}`);
    if(!response.ok) throw new Error('No s’han pogut llegir les dades.');
    const page=await response.json();
    if(!Array.isArray(page)) throw new Error('Resposta inesperada.');
    rows.push(...page);
    if(page.length<limit) break;
  }
  return rows;
}
async function loadAdminHighlightHistory(refreshRounds=true){
  const panel=$('adminHighlights');
  if(!state.admin||!state.session||!panel?.open) return;
  const id=++highlightReadId;
  const isCurrent=()=>id===highlightReadId&&state.admin&&state.session&&panel.open;
  const round=$('adminHighlightsRound'), status=$('adminHighlightsStatus');
  const list=$('adminHighlightsList'), copy=$('adminHighlightsCopy');
  highlightCopyText=''; copy.disabled=true; list.replaceChildren();
  status.textContent='Carregant l’historial…';
  if(refreshRounds) round.disabled=true;
  try{
    if(refreshRounds){
      const key=round.selectedIndex>0?round.value:'';
      const rounds=await readAdminHighlightPages('fantasy_rounds?select=id,round_number,player_round_history!inner(player_id)&player_round_history.limit=1&order=round_number.desc,id.desc',isCurrent);
      if(!isCurrent()) return;
      round.replaceChildren(...rounds.map(r=>new Option(`Jornada ${r.round_number}`,r.id)));
      if(rounds.some(r=>String(r.id)===key)) round.value=key;
      round.disabled=!rounds.length;
    }
    if(!round.value){ status.textContent='Encara no hi ha cap jornada processada.'; return; }
    const heading=round.selectedOptions[0].textContent;
    // Usem l’equip d’aquella jornada, no l’equip actual del jugador.
    const rows=await readAdminHighlightPages(`player_round_history?round_id=eq.${encodeURIComponent(round.value)}&is_highlighted=eq.true&select=real_team_id,player_id,highlight_points,players(name,surname),real_teams(name)&order=real_team_id.asc,highlight_points.desc,player_id.asc`,isCurrent);
    if(!isCurrent()) return;
    if(!rows.length){ status.textContent='No hi ha destacats registrats en aquesta jornada.'; return; }
    const teams=new Map();
    for(const row of rows){
      if(!teams.has(row.real_team_id)) teams.set(row.real_team_id,{name:row.real_teams?.name||'Equip desconegut',players:[]});
      const name=[row.players?.name,row.players?.surname].filter(Boolean).join(' ')||'Nom no disponible';
      teams.get(row.real_team_id).players.push({name,points:Number(row.highlight_points)||0});
    }
    const groups=[...teams.values()].sort((a,b)=>a.name.localeCompare(b.name,'ca',{numeric:true}));
    list.innerHTML=groups.map(g=>`<section class="admin-highlights-team"><h4>${escapeHtml(g.name)}</h4><ol>${g.players.map(p=>`<li><span>${escapeHtml(p.name)}</span> <b>${p.points>0?`+${p.points}`:p.points} punts</b></li>`).join('')}</ol></section>`).join('');
    highlightCopyText=[`⭐ Destacats · ${heading}`,...groups.map(g=>`${g.name}\n${g.players.map((p,i)=>`${i+1}. ${p.name}`).join('\n')}`)].join('\n\n');
    copy.disabled=false;
    status.textContent=`${rows.length} ${rows.length===1?'destacat':'destacats'} · ${groups.length} ${groups.length===1?'equip':'equips'}`;
  }catch{
    if(isCurrent()) status.textContent='No s’ha pogut carregar l’historial. Torna-ho a provar amb «Actualitza».';
  }
}
async function saveAdminResults(){
  if(!state.admin||!state.round)return;
  try{
    for(const s of document.querySelectorAll('[data-admin-team]')){
      const teamId=Number(s.dataset.adminTeam), result=s.value;
      const fn=result ? 'admin_set_round_result' : 'admin_clear_round_result';
      const body=result ? {p_pin:'1234',p_round_id:state.round.id,p_real_team_id:teamId,p_result:result} : {p_pin:'1234',p_round_id:state.round.id,p_real_team_id:teamId};
      const r=await rpc(fn,body); const text=await r.text(); if(!r.ok)throw new Error(text.replace(/^"|"$/g,''));
    }
    await loadData(); await loadAdminData(); setAdminMessage('Resultats desats. Ara els entrenadors poden seleccionar el jugador destacat. Quan estigui tot revisat, prem Processar jornada.');
  }catch(e){setAdminMessage(`Error: ${e.message}`);}
}
async function processCurrentRound(){
  if(!state.admin||!state.round)return;
  let rid=state.round.id, rnum=state.round.round_number, other=false;
  // Si la jornada activa no té resultats però una jornada anterior sí i encara no està processada, ofereix processar aquella
  try{
    const rr=await api(`team_round_results?round_id=eq.${rid}&select=real_team_id`); const has=rr.ok?(await rr.json()).length:0;
    if(!has){
      const lr=await api('fantasy_rounds?select=id,round_number&order=round_number.desc'); const rounds=lr.ok?await lr.json():[];
      for(const x of rounds){
        if(x.id===rid||x.round_number>rnum) continue;
        const [ra,rb]=await Promise.all([api(`team_round_results?round_id=eq.${x.id}&select=real_team_id`),api(`player_round_history?round_id=eq.${x.id}&select=player_id&limit=1`)]);
        const res=ra.ok?(await ra.json()).length:0, done=rb.ok?(await rb.json()).length:0;
        if(res>0&&!done){
          if(!confirm(`La jornada activa (${rnum}) encara no té resultats, però la jornada ${x.round_number} té ${res} resultats i NO està processada.\n\nVols processar la jornada ${x.round_number}?`)) return;
          rid=x.id; rnum=x.round_number; other=true;
        }
        break;
      }
    }
  }catch{}
  const histCount=async()=>{ let n=0; for(const q of [`player_round_history?round_id=eq.${rid}&select=player_id`,`coach_round_history?round_id=eq.${rid}&select=coach_id`]){ try{ const r=await api(q); if(r.ok) n+=(await r.json()).length; }catch{} } return n; };
  const before=await histCount();
  if(before>0&&!confirm('ℹ️ Aquesta jornada ja té punts calculats ('+before+' registres). Processar-la un altre cop NO canviarà els que ja hi són; només hi afegirà els que faltin.\n\nSi has corregit resultats o destacats i vols recalcular-ho tot, cancel·la, prem “Retrocedir última jornada” i processa-la de nou.\n\nVols continuar igualment?'))return;
  if(!confirm('Processar aquesta jornada? Es calcularan punts i valors a partir dels resultats i dels jugadors destacats.'))return;
  const chk=other?null:await checkRound();
  if(chk&&(chk.missRes.length||chk.missHl.length)&&!confirm('⚠️ Falten dades:\n'+(chk.missRes.length?'• Resultats: '+chk.missRes.join(', ')+'\n':'')+(chk.missHl.length?'• Destacats: '+chk.missHl.join(', ')+'\n':'')+'\nSegur que vols processar igualment?')) return;
  if(!(await backupNow())&&!confirm('No s’ha pogut fer la còpia de seguretat. Processar igualment?')) return;
  try{
    const p=await rpc('process_fantasy_round',{p_round_id:rid});
    if(!p.ok) throw new Error((await p.text()).replace(/^"|"$/g,''));
    const c=await rpc('process_coach_round',{p_round_id:rid});
    if(!c.ok) throw new Error((await c.text()).replace(/^"|"$/g,''));
    const after=await histCount();
    await loadData(); await loadAdminData();
    if(after<=before){ setAdminMessage('⚠️ No s’ha canviat res: no hi havia res nou per processar. O bé la jornada ja estava processada, o bé no hi ha resultats desats per a cap equip. Per recalcular-la: “Retrocedir última jornada” i torna a processar.'); }
    else { setAdminMessage('Jornada '+rnum+' processada correctament ('+(after-before)+' registres nous).'); confetti(); }
  }catch(e){setAdminMessage(`Error: ${e.message}`);}
}

async function createNextRound(){
  const next=(state.round?.round_number||0)+1;
  try{
    const r=await rpc('admin_create_round',{p_pin:'1234',p_round_number:next}); const text=await r.text(); if(!r.ok)throw new Error(text.replace(/^"|"$/g,''));
    await rpc('admin_set_market',{p_closes_at:nextFriday().toISOString(),p_manual_closed:false}); await loadData(); await loadAdminData(); setAdminMessage(`Jornada ${next} creada/activada. Mercat obert fins al proper dijous a les 23:59.`);
  }catch(e){setAdminMessage(`Error: ${e.message}`);}
}
async function rollbackLastRound(){
  if(!state.admin)return;
  if(!confirm('Retrocedir l’última jornada processada? Es desfaran els punts, els canvis de valor i els destacats d’aquella jornada. Les plantilles i transferències es mantindran.'))return;
  try{
    const r=await rpc('admin_rollback_last_processed_round',{p_pin:'1234'});
    const text=await r.text();
    if(!r.ok)throw new Error(text.replace(/^"|"$/g,''));
    await loadData();
    await loadAdminData();
    setAdminMessage('Última jornada processada retrocedida correctament. Els valors i punts han tornat a l’estat anterior.');
  }catch(e){setAdminMessage(`No s’ha pogut retrocedir la jornada: ${e.message}`);}
}

async function resetRounds(){
  if(!confirm(`⚠️ ATENCIÓ: RESET TOTAL. Aquesta acció NO es pot desfer.\n\nS’ESBORRARAN:\n• tots els resultats, punts i històrics de jornades\n• les plantilles i els fitxatges de TOTS els usuaris\n\nEs RESTAURARAN:\n• el pressupost de tots els equips a 120 M€\n• el valor de tots els jugadors a 10 M€ i dels entrenadors a 12 M€\n• la Jornada 1 tornarà a ser l’activa\n\nVols continuar?`))return;
  const paraula=prompt('Per confirmar el reset total, escriu RESET (en majúscules):');
  if(paraula!=='RESET'){setAdminMessage('Reset cancel·lat. No s’ha canviat res.');return;}
  try{
    const r=await rpc('admin_reset_rounds',{p_pin:'1234'}); const text=await r.text(); if(!r.ok)throw new Error(text.replace(/^"|"$/g,''));
    await loadData(); await loadAdminData(); setAdminMessage('Reset completat. Jornada 1 activa i dades de prova netes.'); alert('✅ Reset completat. Jornada 1 activa, pressupostos a 120 M€ i valors restaurats.');
  }catch(e){setAdminMessage(`No s’ha pogut fer el reset: ${e.message}`); alert(`⚠️ No s’ha pogut fer el reset: ${e.message}`);}
}
function openAdmin(){showSection('admin');$('adminPinCard').style.display=state.admin?'none':'block';$('adminPanel').style.display=state.admin?'block':'none';}

function syncMoreNav(){
  const more=$('moreTab'); if(!more) return;
  more.classList.toggle('active',!!document.querySelector('nav [data-more-tab].active'));
  if(more.getAttribute('aria-expanded')==='true') closeMoreNav(true);
}
function closeMoreNav(restoreFocus=false){
  $('moreNav').hidden=true; $('moreTab').setAttribute('aria-expanded','false');
  if(restoreFocus) ($('moreTab').offsetWidth ? $('moreTab') : document.querySelector('nav .tab.active'))?.focus({preventScroll:true});
}
function initMoreNav(){
  const more=$('moreTab'), panel=$('moreNav');
  more.onclick=()=>{
    if(!panel.hidden) return closeMoreNav(true);
    const menu=[...document.querySelectorAll('nav [data-more-tab]')].filter(t=>t.style.display!=='none');
    panel.replaceChildren(...menu.map(t=>{
      const b=document.createElement('button'); b.type='button';
      const label=t.querySelector('span')?.textContent.trim()||t.textContent.trim();
      const symbol=t.firstChild?.nodeType===Node.TEXT_NODE?t.firstChild.textContent.trim():'';
      if(symbol){ const icon=document.createElement('span'); icon.className='tab-icon'; icon.setAttribute('aria-hidden','true'); icon.textContent=symbol; b.append(icon); }
      b.append(label);
      if(t.classList.contains('active')) b.setAttribute('aria-current','page');
      b.onclick=()=>showSection(t.dataset.section); return b;
    }));
    panel.hidden=false; more.setAttribute('aria-expanded','true'); panel.querySelector('button')?.focus();
  };
  document.addEventListener('click',e=>{ if(!panel.hidden&&!panel.contains(e.target)&&!more.contains(e.target)) closeMoreNav(); });
  document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&!panel.hidden) closeMoreNav(true); });
  window.matchMedia('(max-width: 760px)').addEventListener('change',()=>closeMoreNav());
}
function init(){
  if(handleRecovery()) return;
  initMoreNav();
  document.querySelectorAll('.tab').forEach(t=>t.addEventListener('click',()=>showSection(t.dataset.section)));
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden&&state.teamId){ loadMarket(); refreshPackDay(); } });
  document.querySelectorAll('.market-tab').forEach(t=>t.addEventListener('click',()=>{state.marketType=t.dataset.market;document.querySelectorAll('.market-tab').forEach(x=>x.classList.toggle('active',x===t));$('search').value='';renderMarket();}));
  $('search').addEventListener('input',renderMarket); $('teamFilter').addEventListener('change',renderMarket);
  $('marketSort').addEventListener('change',()=>{ renderMarket(); if($('marketSort').value==='recent') loadMarketForm(); });
  $('marketCompact').addEventListener('click',e=>{ state.marketCompact=!state.marketCompact; e.currentTarget.setAttribute('aria-pressed',String(state.marketCompact)); e.currentTarget.textContent=state.marketCompact?'Vista amb fotos':'Vista compacta'; renderMarket(); });
  $('loginBtn').onclick=login; $('signupBtn').onclick=signup; $('logoutBtn').onclick=logout;
  const authGate=$('authGate'); if(authGate) authGate.addEventListener('keydown',ev=>{ if(ev.key!=='Enter'||ev.isComposing) return; const t=ev.target; if(!t||t.tagName!=='INPUT'||t.type==='checkbox') return; const map={loginForm:'loginBtn',signupForm:'signupBtn',recoverForm:'recoverBtn',newPassForm:'newPassBtn'}; for(const f in map){ const form=$(f); if(form&&form.contains(t)){ ev.preventDefault(); const b=$(map[f]); if(b&&!b.disabled) b.click(); return; } } });
  initAdminHighlights();
  $('adminUnlock').onclick=adminReset; $('adminSaveResults').onclick=saveAdminResults; $('adminProcessRound').onclick=processCurrentRound; $('adminNewRound').onclick=createNextRound; $('adminRollbackRound').onclick=rollbackLastRound; $('adminResetRounds').onclick=resetRounds;
  let clicks=0, timer=null; $('logoSecret').addEventListener('click',()=>{clicks++;clearTimeout(timer);timer=setTimeout(()=>clicks=0,1200);if(clicks>=5){clicks=0;openAdmin();}});
  const saved=localStorage.getItem('fantasySession');
  if(saved){try{state.session=JSON.parse(saved);state.username=state.session?.user?.user_metadata?.username||state.session?.user?.email?.split('@')[0]||'';refreshSession().then(ok=>ok?ensureFantasyTeam():showAuth());}catch{showAuth();}} else showAuth();
  setInterval(()=>{if(state.session)refreshSession();},45*60*1000);
}

/* ===== GESTIÓ D'ADMINISTRADOR: jugadors, entrenadors, usuaris, fotos i registre ===== */
async function adminRpc(name, body){
  const r=await rpc(name, body);
  if(!r.ok){ const t=await r.text(); let m=t; try{m=JSON.parse(t).message||t;}catch{} alert('⚠️ '+m); return false; }
  return true;
}
async function loadManage(){
  if(!state.admin) return;
  checkRound();
  const [u,l]=await Promise.all([rpc('admin_list_users',{}), api('admin_log?select=*&order=id.desc&limit=30')]);
  state.adminUsers=u.ok?((await u.json())||[]):[]; state.adminLog=l.ok?await l.json():[];
  renderManage(); loadWeek();
}
function coachPrice(c){ return (state.coachMarkets.find(m=>String(m.coach_id)===String(c.id))||{}).current_value??''; }
function renderManage(){
  const box=$('adminManage'); if(!box||!state.admin) return;
  const q=($('manageSearch').value||'').toLowerCase().trim();
  const hit=x=>!q||coachName(x).toLowerCase().includes(q);
  const byName=(a,b)=>coachName(a).localeCompare(coachName(b));
  const teamOpts=sel=>state.teams.map(t=>`<option value="${t.id}"${String(t.id)===String(sel)?' selected':''}>${escapeHtml(t.name)}</option>`).join('');
  const coachOpts=sel=>'<option value="">— Cap —</option>'+state.coaches.slice().sort(byName).map(c=>`<option value="${c.id}"${String(c.id)===String(sel)?' selected':''}>${escapeHtml(coachName(c))}</option>`).join('');
  const ctBlock=c=>{
    const rel=state.coachTeams.filter(r=>String(r.coach_id)===String(c.id));
    const have=new Set(rel.map(r=>String(r.real_team_id)));
    const chips=rel.map(r=>{ const m=state.coachMarkets.find(x=>String(x.coach_id)===String(c.id)&&String(x.real_team_id)===String(r.real_team_id)); return `<span class="mg-chip">${escapeHtml(teamName(r.real_team_id))}${m?` · ${f1(m.current_value)} M€`:''}${rel.length>1?`<button type="button" class="mg-x" data-mg="delct" data-tid="${r.real_team_id}" title="Treure aquest equip" aria-label="Treure aquest equip">✕</button>`:''}</span>`; }).join('');
    const opts=state.teams.filter(t=>!have.has(String(t.id))).map(t=>`<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
    return `<div class="mg-teams" data-cid="${c.id}"><small>Equips que entrena:</small>${chips||'<small>cap</small>'}${opts?`<select class="mg-ct">${opts}</select><button type="button" class="secondary" data-mg="addct">➕ Afegir equip</button>`:''}</div>`;
  };
  const photo=k=>`<label class="secondary mg-ph" title="Pujar foto">📷<input type="file" accept="image/*" hidden data-mgphoto="${k}"></label>`;
  const who=id=>{const u=(state.adminUsers||[]).find(x=>x.user_id===id);return u?(u.username||u.email):'—';};
  const pl=state.players.filter(hit).sort(byName), cs=state.coaches.filter(hit).sort(byName);
  box.innerHTML=`
  <h4>🏀 Jugadors (${pl.length})</h4>
  <div class="mg-row" data-form="1"><input class="mg-n" placeholder="Nom"><input class="mg-s" placeholder="Cognoms"><input class="mg-d" placeholder="Dorsal" inputmode="numeric"><input class="mg-v" placeholder="Valor M€" inputmode="decimal"><select class="mg-t">${teamOpts('')}</select><button class="primary" data-mg="addp">Afegir jugador</button></div>
  ${pl.slice(0,40).map(p=>`<div class="mg-row" data-id="${p.id}"><input class="mg-n" value="${escapeHtml(p.name||'')}"><input class="mg-s" value="${escapeHtml(p.surname||'')}"><input class="mg-d" value="${escapeHtml(p.shirt_number??'')}" inputmode="numeric"><input class="mg-v" value="${escapeHtml(p.current_value??'')}" inputmode="decimal"><select class="mg-t">${teamOpts(p.real_team_id)}</select>${photo('players')}<button class="secondary" data-mg="crop" title="Reenquadrar foto">✂️</button><button class="primary" data-mg="savep">Desar</button><button class="secondary danger" data-mg="delp">Retirar</button></div>`).join('')}
  ${pl.length>40?'<small>Mostrant 40. Usa el cercador per afinar.</small>':''}
  <h4>🧑‍🏫 Entrenadors (${cs.length})</h4>
  <div class="mg-row" data-form="1"><input class="mg-n" placeholder="Nom"><input class="mg-s" placeholder="Cognoms"><input class="mg-v" placeholder="Preu M€" inputmode="decimal"><select class="mg-t">${teamOpts('')}</select><button class="primary" data-mg="addc">Afegir entrenador</button></div>
  ${cs.map(c=>`<div class="mg-row" data-id="${c.id}"><input class="mg-n" value="${escapeHtml(c.name||'')}"><input class="mg-s" value="${escapeHtml(c.surname||'')}"><input class="mg-v" value="${escapeHtml(coachPrice(c))}" inputmode="decimal">${photo('coaches')}<button class="secondary" data-mg="crop" title="Reenquadrar foto">✂️</button><button class="primary" data-mg="savec">Desar</button><button class="secondary danger" data-mg="delc">Retirar</button></div>${ctBlock(c)}`).join('')}
  <h4>👤 Usuaris, entrenadors i administradors</h4>
  ${(state.adminUsers||[]).map(u=>`<div class="mg-row" data-uid="${u.user_id}" data-adm="${u.is_admin?1:0}" data-tbl="${u.is_table?1:0}"><span style="flex:1 1 200px">${escapeHtml(u.username||'')} · <small>${escapeHtml(u.email||'')}</small>${u.is_admin?' 🛡️':''}</span><select class="mg-c">${coachOpts(u.coach_id)}</select><button class="primary" data-mg="role">Desar rol</button><button class="secondary" data-mg="adm">${u.is_admin?'Treure admin':'Fer admin'}</button><button class="secondary" data-mg="noav">🚫 Treure foto</button><button class="secondary" data-mg="tbl">${u.is_table?'📋 Treure de taula':'📋 Fa taula'}</button><span class="mg-adj"><input class="mg-ap" placeholder="± Punts" inputmode="decimal"><input class="mg-ab" placeholder="± M€" inputmode="decimal"><input class="mg-ar" placeholder="Motiu (opcional)"><button class="primary" data-mg="adj">➕ Ajustar</button></span></div>`).join('')||'<small>Sense usuaris.</small>'}
  <h4>📜 Registre d’activitat (últims 30)</h4>
  ${(state.adminLog||[]).map(x=>{const d=x.detall||{};const what=[d.name,d.surname].filter(Boolean).join(' ')||d.user_id||d.id||'';return `<div class="mg-log"><small>${new Date(x.created_at).toLocaleString('ca-ES')} · <b>${escapeHtml(who(x.user_id))}</b> · ${escapeHtml(x.tabla)} ${escapeHtml(x.operacio)} · ${escapeHtml(String(what))}</small></div>`;}).join('')||'<small>Encara no hi ha activitat.</small>'}`;
}
async function compressImage(file,max=600){
  const img=await createImageBitmap(file), k=Math.min(1,max/Math.max(img.width,img.height));
  const c=document.createElement('canvas'); c.width=Math.round(img.width*k); c.height=Math.round(img.height*k);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);
  return new Promise(res=>c.toBlob(res,'image/jpeg',0.82));
}
async function uploadPhoto(kind,id,file){
  try{
    const blob=await compressImage(file), path=`${kind}/${id}-${Date.now()}.jpg`;
    const r=await fetch(`${SUPABASE_URL}/storage/v1/object/fotos/${path}`,{method:'POST',headers:{...headers(),'Content-Type':'image/jpeg'},body:blob});
    if(!r.ok) return alert('⚠️ No s’ha pogut pujar la foto: '+await r.text());
    const url=`${SUPABASE_URL}/storage/v1/object/public/fotos/${path}`;
    if(await adminRpc('admin_set_photo',{p_kind:kind,p_id:id,p_url:url})){ setAdminMessage('✅ Foto pujada.'); await loadData(); await loadManage(); }
  }catch(e){ alert('⚠️ '+e.message); }
}
async function manageClick(e){
  const b=e.target.closest('[data-mg]'); if(!b) return;
  const row=b.closest('.mg-row'), a=b.dataset.mg;
  if(a==='addct'||a==='delct'){
    const tb=b.closest('.mg-teams'); if(!tb) return;
    const cid=Number(tb.dataset.cid), c=state.coaches.find(x=>Number(x.id)===cid); let ok2=false, msg2='';
    if(a==='addct'){ const t=Number(tb.querySelector('.mg-ct')?.value); if(!t) return alert('No queden equips per afegir.'); ok2=await adminRpc('admin_add_coach_team',{p_coach_id:cid,p_team_id:t,p_value:null}); msg2=`Equip afegit a ${coachName(c)}.`; }
    else { const t=Number(b.dataset.tid); if(!confirm(`Treure ${teamName(t)} a ${coachName(c)}?\n\nSi algú el té fitxat per a aquest equip, se li reemborsarà el valor de mercat.`)) return; ok2=await adminRpc('admin_remove_coach_team',{p_coach_id:cid,p_team_id:t}); msg2=`Equip tret a ${coachName(c)}.`; }
    if(ok2){ setAdminMessage('✅ '+msg2); await loadData(); await loadManage(); }
    return;
  }
  const v=s=>(row.querySelector(s)?.value||'').trim();
  const num=s=>v(s)===''?null:Number(v(s).replace(',','.'));
  const nom=()=>`${v('.mg-n')} ${v('.mg-s')}`.trim();
  if(a==='crop') return openCrop(row.querySelector('[data-mgphoto]').dataset.mgphoto,Number(row.dataset.id));
  let ok=false, msg='';
  if(a==='savep'){ ok=await adminRpc('admin_save_player',{p_id:Number(row.dataset.id),p_data:{name:v('.mg-n'),surname:v('.mg-s'),shirt_number:num('.mg-d'),current_value:num('.mg-v'),real_team_id:Number(v('.mg-t'))}}); msg='Jugador desat.'; }
  else if(a==='addp'){ if(!v('.mg-n')) return alert('Cal escriure un nom.'); ok=await adminRpc('admin_save_player',{p_id:null,p_data:{name:v('.mg-n'),surname:v('.mg-s'),shirt_number:num('.mg-d'),current_value:num('.mg-v'),real_team_id:Number(v('.mg-t'))}}); msg='Jugador afegit.'; }
  else if(a==='delp'){ if(!confirm(`Retirar ${nom()}?\n\nDeixarà de sortir al mercat. Si algú el té fitxat, se li reemborsarà el valor actual (${v('.mg-v')||'?'} M€).`)) return; ok=await adminRpc('admin_retire_player',{p_id:Number(row.dataset.id)}); msg='Jugador retirat.'; }
  else if(a==='savec'){ ok=await adminRpc('admin_save_coach',{p_id:Number(row.dataset.id),p_data:{name:v('.mg-n'),surname:v('.mg-s'),current_value:num('.mg-v')}}); msg='Entrenador desat.'; }
  else if(a==='addc'){ if(!v('.mg-n')) return alert('Cal escriure un nom.'); ok=await adminRpc('admin_save_coach',{p_id:null,p_data:{name:v('.mg-n'),surname:v('.mg-s'),current_value:num('.mg-v')},p_team_id:Number(v('.mg-t'))}); msg='Entrenador afegit.'; }
  else if(a==='delc'){ if(!confirm(`Retirar l’entrenador ${nom()}?\n\nSi algú el té fitxat, se li reemborsarà el seu valor de mercat.`)) return; ok=await adminRpc('admin_retire_coach',{p_id:Number(row.dataset.id)}); msg='Entrenador retirat.'; }
  else if(a==='role'){ ok=await adminRpc('admin_set_coach_assignment',{p_pin:'1234',p_user_id:row.dataset.uid,p_coach_id:v('.mg-c')?Number(v('.mg-c')):null}); msg='Rol d’entrenador actualitzat.'; }
  else if(a==='noav'){ if(!confirm('Treure la foto de perfil d’aquest usuari?')) return; ok=await adminRpc('admin_remove_avatar',{p_user_id:row.dataset.uid}); msg='Foto treta.'; }
  else if(a==='tbl'){ ok=await adminRpc('admin_set_table_person',{p_user_id:row.dataset.uid,p_on:row.dataset.tbl!=='1'}); msg='Llista de taula actualitzada.'; }
  else if(a==='adj'){ const pts=num('.mg-ap'), bud=num('.mg-ab');
    if((pts===null||isNaN(pts))&&(bud===null||isNaN(bud))) return alert('Escriu els punts i/o el pressupost a afegir (amb signe menys per restar).');
    const who2=(row.querySelector('span')?.textContent||'aquest usuari').split('·')[0].trim();
    if(!confirm(`Aplicar a ${who2}:\n${pts?(pts>0?'+':'')+pts+' punts\n':''}${bud?(bud>0?'+':'')+bud+' M€':''}`)) return;
    try{ const r=await rpc('admin_adjust_user',{p_user_id:row.dataset.uid,p_points:pts&&!isNaN(pts)?pts:0,p_budget:bud&&!isNaN(bud)?bud:0,p_reason:v('.mg-ar')||null}); const t=await r.text(); if(!r.ok){ let m=t; try{m=JSON.parse(t).message||t;}catch{} return alert('⚠️ '+m); } ok=true; try{ msg=JSON.parse(t); }catch{ msg='Ajust aplicat.'; } }catch(e){ return alert('⚠️ '+e.message); } }
  else if(a==='adm'){ const fer=row.dataset.adm!=='1'; if(!confirm(fer?'Donar permisos d’administrador a aquest usuari?':'Treure els permisos d’administrador a aquest usuari?')) return; ok=await adminRpc('admin_set_admin',{p_user_id:row.dataset.uid,p_admin:fer}); msg='Permisos actualitzats.'; }
  if(ok){ setAdminMessage('✅ '+msg); await loadData(); await loadManage(); }
}
if($('adminManage')){
  $('adminManage').addEventListener('click',manageClick);
  $('adminManage').addEventListener('change',e=>{const i=e.target.closest('[data-mgphoto]'); if(i&&i.files[0]) uploadPhoto(i.dataset.mgphoto,Number(i.closest('.mg-row').dataset.id),i.files[0]);});
  $('manageSearch').addEventListener('input',renderManage);
}

/* ===== MERCAT: tancament setmanal ===== */
function nextFriday(){ return nextThursday(); }
function nextThursday(){ const d=new Date(); d.setHours(23,59,0,0); d.setDate(d.getDate()+((4-d.getDay()+7)%7)); if(d<=new Date()) d.setDate(d.getDate()+7); return d; }
function marketClosed(){ return marketStatus()==='closed'; }
const fmtMarket=t=>t.toLocaleString('ca-ES',{timeZone:'Europe/Madrid',weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
const fmtData=t=>t.toLocaleString('ca-ES',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
async function loadMarket(){
  const owner=state.teamId;
  try{
    const r=await api('market_settings?id=eq.1&select=*');
    const rows=r.ok?await r.json():[];
    if(state.teamId!==owner) return;
    state.market=rows[0]||null;
  }catch{ if(state.teamId!==owner) return; state.market=null; }
  const m=state.market, st=$('adminMarketStatus'), status=marketStatus();
  if(st) st.textContent=status==='unknown'?'Estat: no disponible':status==='closed'?'Estat: 🔒 tancat':`Estat: 🟢 obert${m.closes_at?' fins '+fmtMarket(new Date(m.closes_at)):''}`;
  const inp=$('marketCloseAt'); if(inp) inp.value=m?.closes_at?new Date(new Date(m.closes_at)-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16):'';
  renderMarketBanner();
}
async function loadMarketQuota(){
  const owner=state.teamId;
  try{
    const q=await lgCall('get_my_market_quota');
    if(owner!==state.teamId||!q||String(q.round_id)!==String(state.round?.id)) return;
    state.marketQuota=q; renderMarket();
  }catch{ if(owner===state.teamId){ state.marketQuota=null; renderMarket(); } }
}
function tickMarket(){
  const el=$('marketBanner'), s=$('mkCount');
  if(!el||!el.dataset.status) return;
  if(el.dataset.status!==marketStatus()){ renderMarketBanner(); return; }
  if(!s||!state.market?.closes_at) return;
  const ms=Math.max(0,new Date(state.market.closes_at)-new Date());
  el.classList.toggle('soon',ms<864e5); el.classList.toggle('urgent',ms<3e5);
  const t=Math.ceil(ms/1000), d=Math.floor(t/86400), h=Math.floor(t%86400/3600), mi=Math.floor(t%3600/60), se=t%60;
  const plural=(n,u,pl)=>`${n} ${n===1?u:pl}`;
  s.textContent=`${plural(d,'dia','dies')}, ${plural(h,'hora','hores')}, ${plural(mi,'minut','minuts')} i ${plural(se,'segon','segons')}`;
}
function renderMarketBanner(){
  const el=$('marketBanner'); if(!el) return;
  const m=state.market, status=marketStatus(); el.dataset.status=status;
  document.body.classList.toggle('market-closed',status==='closed');
  el.className='market-banner';
  if(status==='closed'){
    el.classList.add('closed');
    el.innerHTML='<span class="lock">🔒</span> <b>Mercat tancat.</b><span> No es poden fer fitxatges, vendes ni canvis de capità.</span>';
  }else if(status==='unknown'){
    el.innerHTML='<b>Estat del mercat no disponible.</b> Torna-ho a provar.';
  }else if(m.closes_at){
    const t=new Date(m.closes_at);
    el.innerHTML=`🟢 <b>Mercat obert</b> fins al ${fmtMarket(t)}.<br>⏱️ Es tancarà en <b id="mkCount" aria-hidden="true"></b>`;
    tickMarket();
  }else el.innerHTML='🟢 <b>Mercat obert.</b>';
  renderAnnounce(); renderMarket();
}
async function saveMarket(closesAt,manual,msg){ if(await adminRpc('admin_set_market',{p_closes_at:closesAt,p_manual_closed:manual})){ setAdminMessage('✅ '+msg); await loadMarket(); if(!state.market) alert('⚠️ S’ha desat, però no es pot llegir l’estat del mercat. Falta el permís de lectura a la taula market_settings (executa el SQL d’arreglament).'); else alert('✅ '+msg+(marketClosed()?' El mercat està tancat.':(state.market.closes_at?' El mercat es tancarà el '+fmtData(new Date(state.market.closes_at))+'.':''))); } }
if($('marketSave')){
  $('marketSave').onclick=()=>{ const v=$('marketCloseAt').value; saveMarket(v?new Date(v).toISOString():null,false,'Tancament desat.'); };
  $('marketCloseNow').onclick=()=>{ if(confirm('Tancar el mercat ara mateix?')) saveMarket(state.market?.closes_at||null,true,'Mercat tancat.'); };
  $('marketOpenNow').onclick=()=>{ if(confirm('Obrir el mercat fins al proper dijous a les 23:59?')) saveMarket(nextFriday().toISOString(),false,'Mercat obert.'); };
}
setInterval(tickMarket,1000);

/* ===== ESTADÍSTIQUES DE JUGADOR ===== */
const f1=v=>Number(v||0).toFixed(1).replace('.',',');
function svgLine(vals,labs,fmt,inv){
  const W=320,H=150,p=28,n=vals.length,mn=Math.min(...vals),mx=Math.max(...vals),r=(mx-mn)||1,st=Math.ceil(n/7),F=fmt||f1;
  const x=i=>n>1?p+i*(W-2*p)/(n-1):W/2, y=inv?(v=>p+8+((v-mn)/r)*(H-2*p-8)):(v=>H-p-((v-mn)/r)*(H-2*p-8));
  const pts=vals.map((v,i)=>`${x(i)},${y(v)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg">${inv?'':`<polygon points="${x(0)},${H-p} ${pts} ${x(n-1)},${H-p}" fill="rgba(232,118,44,.14)"/>`}<polyline class="draw" pathLength="1" points="${pts}" fill="none" stroke="#e8762c" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>${vals.map((v,i)=>`<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="#e8762c"/>${i%st===0||i===n-1?`<text x="${x(i)}" y="${y(v)-9}" text-anchor="middle" font-size="9" font-weight="700" fill="#24332c">${F(v)}</text><text x="${x(i)}" y="${H-8}" text-anchor="middle" font-size="9" fill="#5d6d65">${labs[i]}</text>`:''}`).join('')}</svg>`;
}
function svgBars(rows,labs){
  const W=320,H=150,p=28,n=rows.length, tots=rows.map(r=>Number(r.total_points||0)), mx=Math.max(1,...tots), mn=Math.min(0,...tots), cw=(W-2*p)/n, bw=Math.min(30,cw-6);
  const y=v=>H-p-((v-mn)/(mx-mn))*(H-2*p-10), seg=(x,a,b,c)=>`<rect x="${x}" y="${Math.min(y(a),y(b))}" width="${bw}" height="${Math.max(0,Math.abs(y(a)-y(b)))}" rx="3" fill="${c}"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="st-svg"><line x1="${p}" x2="${W-p}" y1="${y(0)}" y2="${y(0)}" stroke="#ccd5cf"/>${rows.map((r,i)=>{const w=Number(r.win_points||0),h=Number(r.highlight_points||0),cx=p+cw*(i+.5),x=cx-bw/2;return seg(x,0,w,w<0?'#c0392b':'#0f6b46')+seg(x,w,w+h,'#e8762c')+`<text x="${cx}" y="${y(Math.max(w+h,0))-4}" text-anchor="middle" font-size="9" font-weight="700" fill="#24332c">${f1(w+h)}</text><text x="${cx}" y="${H-8}" text-anchor="middle" font-size="9" fill="#5d6d65">${labs[i]}</text>`;}).join('')}</svg>`;
}
function closeStats(){ const m=$('statsModal'); if(m) m.classList.remove('open'); document.body.style.overflow=''; }
async function openStats(id,kind='player',teamId=null){
  const isC=kind==='coach';
  const p=isC?state.coaches.find(x=>Number(x.id)===id):state.players.find(x=>Number(x.id)===id); if(!p) return;
  const tid=isC?teamId:p.real_team_id;
  let m=$('statsModal');
  if(!m){ m=document.createElement('div'); m.id='statsModal'; m.className='st-modal'; document.body.appendChild(m);
    m.addEventListener('click',e=>{ if(e.target===m||e.target.closest('.st-close')) closeStats(); });
    document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeStats(); }); }
  const photo=isC?((p.photo_url&&p.photo_url.includes('/storage/v1/'))?p.photo_url:`entrenador-${id}.jpeg`):p.photo_url, em=isC?'🧑‍🏫':'👤';
  const ph=photo?`<img src="${escapeHtml(photo)}" alt="" data-ph="${em}" onerror="fixImageError(this)">`:(isC?`<div class="photo-placeholder">${em}</div>`:'<img src="logo.png" alt="" class="logo-ph">');
  const nm=isC?coachName(p):`${p.name} ${p.surname||''}`;
  const head=`<button class="st-close" aria-label="Tancar">✕</button><div class="st-head">${ph}<div><h3>${escapeHtml(nm)}</h3><small>🏀 ${escapeHtml(teamName(tid))} · ${isC?'Entrenador':'#'+escapeHtml(String(p.shirt_number??'—').replace(/\.0$/,''))}</small></div></div>`;
  m.innerHTML=`<div class="st-card">${head}<p>Carregant estadístiques…</p></div>`; m.classList.add('open'); document.body.style.overflow='hidden';
  const hUrl=isC?`coach_round_history?coach_id=eq.${id}${tid?`&real_team_id=eq.${tid}`:''}&order=round_id.asc&select=*`:`player_round_history?player_id=eq.${id}&order=round_id.asc&select=*`;
  const [hr,rr,pr]=await Promise.all([api(hUrl),api('fantasy_rounds?select=id,round_number'),rpc(isC?'get_coach_popularity':'get_player_popularity',isC?{p_coach_id:id}:{p_player_id:id})]);
  const rows=hr.ok?await hr.json():[]; const rn={}; (rr.ok?await rr.json():[]).forEach(x=>rn[x.id]=x.round_number);
  const pop=pr.ok?await pr.json().catch(()=>null):null; const lab=r=>'J'+(rn[r.round_id]??'?');
  const mk=isC?state.coachMarkets.find(r=>String(r.coach_id)===String(id)&&String(r.real_team_id)===String(tid)):null;
  const cur=Number(isC?(mk?.current_value??p.current_value??0):(p.current_value||0)), ini=rows.length?Number(rows[0].value_after)-Number(rows[0].value_change):cur, delta=cur-ini;
  const pts=rows.reduce((s,r)=>s+Number(r.total_points||0),0), wins=rows.filter(r=>r.result==='win').length, hl=rows.filter(r=>r.is_highlighted).length, streak=rows.length?Number(rows[rows.length-1].win_streak||0):0;
  const tile=(k,v,c='')=>`<div><small>${k}</small><b class="${c}">${v}</b></div>`;
  const pct=pop&&Number(pop.teams)?Math.round(100*Number(pop.owners)/Number(pop.teams)):null;
  const body=`<div class="st-kpis">${tile('Punts totals',f1(pts))}${tile('Jornades',rows.length)}${tile('Victòries',`${wins}/${rows.length}`)}${isC?tile('Variació',`${delta>=0?'+':''}${f1(delta)} M€`,delta>=0?'st-up':'st-down'):tile('Destacat',`${hl} ${hl===1?'cop':'cops'}`)}${tile('Ratxa',streak)}${tile('Valor',money(cur))}</div>`
   +(rows.length?`<h4>Evolució del valor <span class="${delta>=0?'st-up':'st-down'}">${delta>=0?'▲ +':'▼ '}${f1(delta)} M€</span></h4>${svgLine([ini,...rows.map(r=>Number(r.value_after))],['Inici',...rows.map(lab)])}<h4>Punts per jornada</h4>${svgBars(rows.slice(-12),rows.slice(-12).map(lab))}<div class="st-legend"><i style="background:#0f6b46"></i>Victòria${isC?'':'<i style="background:#e8762c"></i>Destacat'}</div>`:'<p class="st-empty">Encara no hi ha jornades processades. Les gràfiques apareixeran quan es processi la primera jornada.</p>')
   +(pct!==null?`<h4>Popularitat</h4><div class="st-bar"><i style="width:${pct}%"></i></div><small>${pop.owners} de ${pop.teams} equips el tenen (${pct}%)</small>`:'');
  m.innerHTML=`<div class="st-card">${head}${body}</div>`;
}
document.addEventListener('click',e=>{ if(Date.now()-(window.__dragged||0)<400) return; const act=e.target.closest('[data-act]'); if(act){ const id=Number(act.dataset.id); return act.dataset.act==='cap'?setCaptain(id):sellPlayer(id); } if(e.target.closest('button,a,input,select,label,#statsModal')) return; const c=e.target.closest('[data-pid]'); if(c) return openStats(Number(c.dataset.pid)); const k=e.target.closest('[data-cid]'); if(k) openStats(Number(k.dataset.cid),'coach',k.dataset.ctid); });

function openCrop(kind,id){
  const p=(kind==='players'?state.players:state.coaches).find(x=>Number(x.id)===id); if(!p) return;
  const url=kind==='players'?p.photo_url:((p.photo_url&&p.photo_url.includes('/storage/v1/'))?p.photo_url:`entrenador-${id}.jpeg`);
  if(!url) return alert('Aquest jugador no té foto per reenquadrar. Puja’n una amb el botó 📷.');
  const m=document.createElement('div'); m.className='st-modal open'; m.id='cropModal';
  m.innerHTML=`<div class="st-card"><button class="st-close" aria-label="Tancar">✕</button><h3 class="crop-title">Reenquadrar foto</h3><p class="st-empty">Arrossega la foto i usa el control per ampliar-la. El cercle mostra com es veurà.</p><div class="crop-box" id="cropBox"><img id="cropImg" crossorigin="anonymous" alt=""><div class="crop-mask"></div></div><input id="cropZoom" type="range" min="1" max="3" step="0.01" value="1" style="width:100%"><div class="mg-row"><button class="primary" id="cropSave">Desar enquadrament</button><button class="secondary" id="cropCancel">Cancel·lar</button></div></div>`;
  document.body.appendChild(m); document.body.style.overflow='hidden';
  const close=()=>{ m.remove(); document.body.style.overflow=''; };
  const img=$('cropImg'), box=$('cropBox'), B=box.clientWidth; let z=1,ox=0,oy=0,w=1,h=1,k0=1,drag=null;
  const apply=()=>{ const W=w*k0*z,H=h*k0*z; ox=Math.min(0,Math.max(B-W,ox)); oy=Math.min(0,Math.max(B-H,oy)); Object.assign(img.style,{width:W+'px',height:H+'px',left:ox+'px',top:oy+'px'}); };
  img.onload=()=>{ w=img.naturalWidth; h=img.naturalHeight; k0=B/Math.min(w,h); ox=(B-w*k0)/2; oy=0; apply(); };
  img.onerror=()=>{ alert('No s’ha pogut carregar la foto.'); close(); };
  img.src=url;
  box.addEventListener('pointerdown',e=>{ drag={x:e.clientX,y:e.clientY,ox,oy}; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove',e=>{ if(!drag) return; ox=drag.ox+e.clientX-drag.x; oy=drag.oy+e.clientY-drag.y; apply(); });
  box.addEventListener('pointerup',()=>{ drag=null; });
  $('cropZoom').addEventListener('input',e=>{ const cx=(B/2-ox)/(w*k0*z), cy=(B/2-oy)/(h*k0*z); z=Number(e.target.value); ox=B/2-cx*w*k0*z; oy=B/2-cy*h*k0*z; apply(); });
  m.addEventListener('click',e=>{ if(e.target===m||e.target.closest('.st-close')||e.target.id==='cropCancel') close(); });
  $('cropSave').onclick=()=>{
    try{
      const f=k0*z, c=document.createElement('canvas'); c.width=c.height=600;
      c.getContext('2d').drawImage(img,-ox/f,-oy/f,B/f,B/f,0,0,600,600);
      c.toBlob(async blob=>{ close(); await uploadPhoto(kind,id,blob); },'image/jpeg',.88);
    }catch(err){ alert('⚠️ No s’ha pogut desar l’enquadrament: '+err.message); }
  };
}
/* ===== GUIA PER A NOUS USUARIS ===== */
const TOUR=[
 {i:'🏀',t:'Benvingut al Fantasy!',h:`<p>Crea el teu equip ideal amb <b>jugadors i entrenadors reals</b> del Club Bàsquet Alella. Quan els seus equips guanyen, <b>tu sumes punts</b> i puges a la classificació.</p><ul><li>Comences amb <b>120 M€</b> de pressupost.</li><li>Pots tenir <b>8 jugadors</b> i <b>2 entrenadors</b>.</li><li>Cada jornada es calculen els punts amb els resultats reals.</li></ul><p>Aquesta guia t’explica cada cosa en un minut.</p>`},
 {i:'📋',t:'La pantalla d’inici',go:'home',h:`<p>A la targeta taronja de dalt tens el teu resum:</p><ul><li><b>Pressupost</b>: els M€ que et queden per fitxar.</li><li><b>8/8 jugadors · 2/2 entrenadors</b>: quants en tens de cada.</li><li><b>Jornada</b>: la jornada en curs.</li><li><b>Els teus punts</b>: els que portes acumulats.</li></ul><p>Sota hi ha la franja del <b>mercat</b>: 🟢 obert (amb compte enrere), ⏳ queda poc, o 🔒 tancat.</p>`},
 {i:'🧭',t:'Les pestanyes',h:`<div class="tour-legend"><b>⌂ Inici</b><span>Resum de la teva situació</span><b>👕 Plantilla</b><span>El teu equip sobre la pista</span><b>🏀 Mercat</b><span>Fitxar jugadors i entrenadors</span><b>🏟️ Equips</b><span>Els equips reals, amb les seves estadístiques</span><b>🏆 Classificació</b><span>Qui va primer</span><b>📅 Resultats</b><span>Resultats reals de cada jornada</span><b>ℹ️ Regles</b><span>Totes les normes</span></div>`},
 {i:'🛒',t:'El mercat',go:'market',h:`<p>Aquí fitxes jugadors i entrenadors. Canvia entre <b>Jugadors</b> i <b>Entrenadors</b> a dalt, i fes servir el cercador i el filtre d’equip.</p><ul><li>Prem <span class="demo">Fitxar · 10,0 M€</span> per fitxar. A la compra s’hi suma una <b>comissió del 5%</b>.</li><li>Toca la targeta (no el botó) per veure’n les <b>estadístiques</b>.</li><li>Cada targeta mostra el <b>valor</b> i els <b>punts</b> que porta.</li></ul>`},
 {i:'👕',t:'La teva plantilla',go:'team',h:`<p>És el teu equip: els <b>entrenadors a dalt</b> i els <b>8 jugadors</b> sobre la pista.</p><div class="tour-legend"><span class="demo">C</span><span>El <b>capità</b>: suma <b>+10 punts extra</b> al teu equip cada jornada que <b>guanya</b></span><span class="demo grey">☆ / ⭐</span><span>Fer capità aquest jugador</span><span class="demo grey">💸</span><span>Vendre’l: et retornen el valor actual, sense comissió</span><span class="demo grey">+</span><span>Lloc buit: et porta al mercat per fitxar-ne un</span></div><p>Pots <b>arrossegar</b> els jugadors per ordenar-los al teu gust. Al mòbil, mantén premuda la targeta un moment i arrossega.</p>`},
 {i:'📊',t:'Estadístiques',h:`<p>Toca qualsevol targeta de jugador o d’entrenador per obrir la seva fitxa:</p><ul><li>Punts totals, victòries, ratxa i valor.</li><li>Gràfica de l’<b>evolució del valor</b> i dels <b>punts per jornada</b>.</li><li>La <b>popularitat</b>: quants equips Fantasy el tenen.</li></ul><p>A <b>Equips</b> hi ha tots els integrants de cada equip real, amb els partits guanyats i la popularitat.</p>`},
 {i:'⭐',t:'Com es guanyen punts',go:'rules',h:`<ul><li><b>Victòria</b> del seu equip: <b>+10 punts</b> per cada jugador teu. Amb <b>ratxa</b> 🔥 (victòries seguides) en suma més: <b>11</b> la 2a seguida, <b>12</b> la 3a, <b>13</b> la 4a…</li><li><b>Derrota</b>: <b>−4 punts</b> per cada jugador teu i la ratxa es reinicia.</li><li><b>Jugadors destacats</b>: l’entrenador n’escull fins a 3 per ordre després del partit: <b>+7, +5 i +3 punts</b> extra, encara que l’equip perdi.</li><li><b>Entrenadors</b>: sumen punts quan el seu equip guanya, amb bonus per ratxa.</li><li><b>Capità</b>: <b>+10 punts extra</b> a la teva classificació cada jornada en què el teu capità <b>guanya</b>.</li><li>Només compten els punts que genera cada jugador o entrenador <b>mentre és a la teva plantilla</b>.</li></ul><p>A més, el <b>valor</b> de jugadors i entrenadors canvia després de cada jornada segons els resultats.</p>`},
 {i:'🔒',t:'Normes del mercat',h:`<ul><li>Pressupost inicial: <b>120 M€</b>. Comprar té un <b>5% de comissió</b>; vendre, cap.</li><li>Màxim <b>8 jugadors</b> i <b>2 entrenadors</b>.</li><li>Màxim <b>1 jugador de cada equip real</b>, amb una excepció: <b>a partir del 5 d’octubre pots tenir-ne 2 del mateix equip</b>, però només d’un equip.</li><li>Màxim <b>2 fitxatges per jornada</b>. Els <b>equips nous</b> no tenen aquest límit fins que han completat la plantilla (10 fitxatges: 8 jugadors + 2 entrenadors); abans dels primers resultats tampoc.</li><li>El mercat <b>tanca cada dijous a les 23:59</b> i no s’obre fins que comença la jornada següent. Així ningú fitxa sabent ja els resultats. Tancat, tampoc es pot vendre ni canviar el capità.</li></ul>`},
 {i:'🏆',t:'Classificació i resultats',go:'ranking',h:`<ul><li>A <b>Classificació</b> veus tots els equips per punts. La teva fila porta l’etiqueta <span class="demo">TU</span>, i a dalt hi ha la teva posició. 🥇🥈🥉 són els tres primers.</li><li>A <b>Resultats</b> tens els resultats reals de cada jornada.</li></ul>`},
 {i:'👀',t:'Vés a veure partits',go:'home',h:`<p>Si vens a veure un partit d’un altre equip del club, a l’<b>Inici</b> prem <span class="demo">📷 He vingut a veure un partit</span> i escaneja el <b>QR de la taula</b>: sumes <b>+3 punts</b>.</p><ul><li>A l’<b>Inici</b> veuràs el <b>calendari d’aquesta jornada</b>: tots els partits, a casa (🏠) i a fora (✈️), amb l’hora i l’estat. El QR només hi és als partits a casa. Els marcats amb <b>⭐ x2</b> donen el doble de punts.</li><li>Si vas a veure partits <b>setmanes seguides</b>, tens bonus: <b>+2</b> a la 3a setmana i <b>+5</b> a la 5a.</li><li>Completa les <b>missions</b> i convida amics amb el teu <b>codi</b> per sumar punts extra.</li><li>Només un cop per partit.</li><li>El QR canvia cada pocs segons: s’ha d’escanejar allà mateix.</li><li>Si fas taula en un partit, tens la pestanya <b>Taula</b> amb el QR del teu partit.</li></ul>`},
 {i:'🧑‍🏫',t:'Ets entrenador?',h:`<p>Si ets entrenador del club, registra’t amb el teu correu habitual i l’administrador vincularà el teu compte. Veuràs una pestanya <b>Entrenador</b> on, després de cada partit, pots triar els <b>3 jugadors destacats</b> del teu equip per ordre d’importància (+7, +5 i +3 punts).</p>`},
 {i:'🔮',t:'Pronòstics',go:'home',h:`<p>Cada jornada, a l’<b>Inici</b>, pots pronosticar fins a <b>5 equips</b> del club: <b>guanyaran o perdran</b>.</p><ul><li><b>+2 punts</b> per cada encert.</li><li><b>+3 extra</b> si els encertes tots (mínim 3 pronòstics).</li><li>Es tanquen amb el mercat, dijous a les 23:59. Quan es tanquen, veuràs què pensen els altres usuaris.</li></ul>`},
 {i:'🎉',t:'Tot a punt!',go:'market',h:`<p>Ja saps tot el que cal. Comença fitxant el teu equip des del <b>Mercat</b>, i recorda que tanca el dijous a les 23:59.</p><p>Pots tornar a veure aquesta guia quan vulguis amb el botó <span class="demo dark">❓ Guia</span> de dalt a la dreta, o des de la pestanya Regles.</p>`}
];
function openTour(start=0){
  let i=start, m=$('tourModal');
  if(!m){ m=document.createElement('div'); m.id='tourModal'; m.className='st-modal'; document.body.appendChild(m); }
  const close=()=>{ m.classList.remove('open'); document.body.style.overflow=''; };
  const draw=()=>{ const s=TOUR[i], last=i===TOUR.length-1;
    m.innerHTML=`<div class="st-card tour"><button class="st-close" aria-label="Tancar">✕</button><div class="tour-hero">${s.i}</div><h3>${s.t}</h3><div class="tour-body">${s.h}</div><div class="tour-dots">${TOUR.map((_,k)=>`<i class="${k===i?'on':''}"></i>`).join('')}</div><div class="tour-nav"><button class="secondary" data-t="prev" ${i?'':'disabled'}>← Enrere</button>${s.go?'<button class="secondary" data-t="go">Veure-ho</button>':''}<button class="primary" data-t="next">${last?'Començar! 🏀':'Següent →'}</button></div></div>`; };
  m.onclick=e=>{ if(e.target===m||e.target.closest('.st-close')) return close(); const b=e.target.closest('[data-t]'); if(!b) return; const a=b.dataset.t;
    if(a==='prev'&&i>0){ i--; draw(); } else if(a==='next'){ if(i<TOUR.length-1){ i++; draw(); } else close(); } else if(a==='go'){ const g=TOUR[i].go; close(); showSection(g); } };
  draw(); m.classList.add('open'); document.body.style.overflow='hidden';
}
function maybeTour(){ const uid=state.session?.user?.id; if(!uid) return; const k='tour_'+uid; if(localStorage.getItem(k)) return; localStorage.setItem(k,'1'); setTimeout(()=>openTour(),700); }
if($('helpBtn')) $('helpBtn').addEventListener('click',()=>openTour());

/* ===== PRIVACITAT, RECUPERACIÓ, COPIA, AVISOS, NOM D'EQUIP ===== */
function handleRecovery(){
  const hp=new URLSearchParams(location.hash.slice(1));
  if(hp.get('type')!=='recovery'||!hp.get('access_token')) return false;
  state.recoveryToken=hp.get('access_token'); history.replaceState(null,'',location.pathname+location.search);
  ['loginForm','signupForm','recoverForm'].forEach(id=>$(id).style.display='none'); $('newPassForm').style.display='block'; return true;
}
async function recoverPassword(){
  const email=$('recoverEmail').value.trim(); if(!email) return setAuthMessage('Escriu el teu correu.');
  const r=await fetch(`${SUPABASE_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(location.origin+location.pathname)}`,{method:'POST',headers:{apikey:SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({email})});
  setAuthMessage(r.ok?'Si el correu existeix, t’hem enviat un enllaç per crear una nova contrasenya. Revisa també la carpeta de correu brossa.':'No s’ha pogut enviar el correu. Torna-ho a provar més tard.',r.ok);
}
async function setNewPassword(){
  const p=$('newPass').value, p2=$('newPass2').value;
  if(p.length<6) return setAuthMessage('La contrasenya ha de tenir com a mínim 6 caràcters.'); if(p!==p2) return setAuthMessage('Les contrasenyes no coincideixen.');
  const r=await fetch(`${SUPABASE_URL}/auth/v1/user`,{method:'PUT',headers:{apikey:SUPABASE_ANON_KEY,Authorization:'Bearer '+state.recoveryToken,'Content-Type':'application/json'},body:JSON.stringify({password:p})});
  if(!r.ok) return setAuthMessage('No s’ha pogut canviar la contrasenya. L’enllaç pot haver caducat: demana’n un de nou.');
  state.recoveryToken=null; $('newPassForm').style.display='none'; $('loginForm').style.display='block'; setAuthMessage('Contrasenya actualitzada. Ja pots iniciar sessió.',true);
}
function showAuthForm(id){ ['loginForm','signupForm','recoverForm','newPassForm'].forEach(x=>$(x).style.display=x===id?'block':'none'); setAuthMessage(''); }
$('forgotLink').addEventListener('click',e=>{ e.preventDefault(); showAuthForm('recoverForm'); });
$('backLogin').addEventListener('click',e=>{ e.preventDefault(); showAuthForm('loginForm'); });
$('recoverBtn').addEventListener('click',recoverPassword); $('newPassBtn').addEventListener('click',setNewPassword);
['showLogin','showSignup'].forEach(id=>$(id).addEventListener('click',()=>{ $('recoverForm').style.display='none'; $('newPassForm').style.display='none'; }));
function openPrivacy(){
  let m=$('privacyModal');
  if(!m){ m=document.createElement('div'); m.id='privacyModal'; m.className='st-modal'; document.body.appendChild(m); m.addEventListener('click',e=>{ if(e.target===m||e.target.closest('.st-close')) m.classList.remove('open'); }); }
  m.innerHTML=`<div class="st-card tour"><button class="st-close" aria-label="Tancar">✕</button><h3>Avís de privacitat</h3><div class="tour-body"><p><b>Responsable:</b> Club Bàsquet Alella.</p><p><b>Quines dades guardem:</b> el teu nom d’usuari, el correu electrònic, la contrasenya (xifrada) i la teva activitat al joc (plantilla, fitxatges i classificació).</p><p><b>Per a què:</b> només per gestionar el teu compte i el joc Fantasy del club. No es cedeixen a tercers ni s’utilitzen amb finalitats comercials. Les dades s’emmagatzemen en un servei d’allotjament (Supabase) que actua com a proveïdor tècnic.</p><p><b>Dades del club:</b> els noms (i, si n’hi ha, les imatges) de jugadors i entrenadors només els poden veure els usuaris registrats.</p><p><b>Menors:</b> els menors de 14 anys necessiten l’autorització del pare, la mare o el tutor legal per registrar-se.</p><p><b>Base legal:</b> el teu consentiment, que pots retirar en qualsevol moment.</p><p><b>Els teus drets:</b> pots demanar accedir a les teves dades, rectificar-les o que s’eliminin, adreçant-te al Club Bàsquet Alella.</p></div></div>`;
  m.classList.add('open');
}
$('openPrivacy').addEventListener('click',e=>{ e.preventDefault(); openPrivacy(); });

async function checkRound(){
  if(!state.round) return null; const rid=state.round.id, el=$('adminChecklist');
  const [rr,hh]=await Promise.all([api(`team_round_results?round_id=eq.${rid}&select=real_team_id,result`),api(`team_round_highlights?round_id=eq.${rid}&select=real_team_id,pos`)]);
  const res=rr.ok?await rr.json():[], hl=hh.ok?await hh.json():[];
  const withRes=new Set(res.filter(x=>x.result).map(x=>String(x.real_team_id))), hlCount={}; hl.forEach(x=>{hlCount[String(x.real_team_id)]=(hlCount[String(x.real_team_id)]||0)+1;}); const withHl=new Set(Object.keys(hlCount).filter(k=>hlCount[k]>=3));
  const missRes=state.teams.filter(t=>!withRes.has(String(t.id))).map(t=>t.name), missHl=state.teams.filter(t=>withRes.has(String(t.id))&&!withHl.has(String(t.id))).map(t=>t.name);
  if(el) el.innerHTML=`<div>${missRes.length?'⚠️':'✅'} Resultats: ${withRes.size}/${state.teams.length}${missRes.length?' · falten: '+escapeHtml(missRes.join(', ')):''}</div><div>${missHl.length?'⚠️':'✅'} Destacats complets (3 per equip amb resultat): ${withRes.size-missHl.length}/${withRes.size}${missHl.length?' · falten: '+escapeHtml(missHl.join(', ')):''}</div>`;
  return {missRes,missHl};
}
async function backupNow(){
  try{
    const r=await rpc('admin_export',{}); if(!r.ok) throw new Error(await r.text());
    const blob=new Blob([JSON.stringify(await r.json())],{type:'application/json'}), a=document.createElement('a');
    a.href=URL.createObjectURL(blob); a.download=`copia-fantasy-${new Date().toISOString().slice(0,10)}.json`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),4000); setAdminMessage('✅ Còpia de seguretat descarregada.'); return true;
  }catch(e){ alert('⚠️ No s’ha pogut fer la còpia: '+e.message); return false; }
}
async function loadAnnounce(){
  try{ const r=await api('announcements?active=eq.true&order=id.desc&limit=1&select=id,text,created_at'); state.announce=r.ok?((await r.json())[0]||null):null; }
  catch{ state.announce=null; }
  renderAnnounce();
}
function isMarketOpenAnnouncement(text){
  const t=String(text||'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
  return /^(?:📣\s*)?(?:ja podeu (?:fer (?:els )?fitxatges|fitxar)|(?:el )?mercat (?:ja )?(?:es|esta) obert)\b[^.!?\n]*(?:[.!?‼️]+\s*)?$/.test(t);
}
function renderAnnounce(){
  const el=$('announceBanner'), a=state.announce; if(!el) return;
  let visible=!!a&&!localStorage.getItem('ann_'+a.id);
  if(visible&&isMarketOpenAnnouncement(a.text)){
    const created=Date.parse(a.created_at), cutoff=Date.parse(state.market?.closes_at);
    visible=marketStatus()==='open'&&Number.isFinite(created)&&Date.now()-created<7*864e5&&(!Number.isFinite(cutoff)||created>cutoff-7*864e5);
  }
  el.innerHTML=visible?`<span>📣 ${escapeHtml(a.text)}</span><button data-ann="${escapeHtml(a.id)}" aria-label="Tancar l’avís">✕</button>`:'';
}
$('announceBanner').addEventListener('click',e=>{ const b=e.target.closest('[data-ann]'); if(b){ localStorage.setItem('ann_'+b.dataset.ann,'1'); renderAnnounce(); } });
$('adminCheckBtn').onclick=checkRound; $('adminBackup').onclick=backupNow;
$('annPost').onclick=async()=>{ const t=$('annText').value.trim(); if(t.length<3) return alert('Escriu un avís.'); if(await adminRpc('admin_post_announcement',{p_text:t})){ $('annText').value=''; alert('✅ Avís publicat.'); await loadAnnounce(); } };
$('annClear').onclick=async()=>{ if(confirm('Retirar els avisos actius?')&&await adminRpc('admin_clear_announcements',{})){ alert('✅ Avisos retirats.'); await loadAnnounce(); } };
$('renameTeam').onclick=async()=>{
  const n=prompt('Nom del teu equip (3 a 24 caràcters). Deixa-ho buit per tornar al nom d’usuari:',state.team?.custom_name||''); if(n===null) return;
  const r=await rpc('set_team_name',{p_name:n.trim()});
  if(!r.ok){ const t=await r.text(); let m=t; try{m=JSON.parse(t).message||t;}catch{} return alert('⚠️ '+m); }
  alert('✅ Nom actualitzat.'); await loadData();
};

/* ===== CONSELLS AUTOMÀTICS ===== */
const TIP_MS=12000; /* temps entre frases, en mil·lisegons (12000 = 12 s) */
const TIPS=[
"Cada setmana, a l’Inici, tens el resum de la jornada: equips, jugador i joia de la jornada.",
"Toca una insígnia per veure què cal fer per aconseguir-la. Algunes són molt difícils!",
"Crea una lliga privada amb la família o els amics a Classificació → 👥 Lligues.",
"Tens algun dubte? Toca el botó 💬 Ajuda de dalt a la dreta i l’assistent te’l resol.",
"Comences amb 120 M€: gasta’ls amb cap, no cal fitxar-ho tot el primer dia.",
"Una plantilla completa té 8 jugadors i 2 entrenadors.",
"Pots tenir 2 jugadors del mateix equip real, però només una vegada: la resta, d’equips diferents!",
"Comprar té una comissió del 5%; vendre no en té cap.",
"Pots fer un màxim de 2 fitxatges per jornada. Si el teu equip és nou, pots fitxar tots els que vulguis fins a completar la plantilla (abans dels primers resultats, també).",
"o|El mercat tanca el dijous a les 23:59. No ho deixis per a l’últim minut!",
"c|El mercat és tancat: aprofita per revisar la plantilla i planificar els pròxims fitxatges.",
"o|Vigila el compte enrere de dalt de tot: marca quan tanca el mercat.",
"El mercat no es reobre fins que comença la jornada següent.",
"Pronostica fins a 5 equips cada jornada: +2 per encert i +3 si els encertes tots!",
"Quan es tanquen els pronòstics, podràs veure quin percentatge d’usuaris creu que guanyarà cada equip.",
"Anar a veure partits setmanes seguides dona bonus: +2 a la 3a setmana i +5 a la 5a!",
"Mira les missions de l’Inici: són punts fàcils cada setmana.",
"Convida un amic amb el teu codi: tots dos sumeu +5 punts.",
"Quan un partit surt marcat amb ⭐ x2, els punts d’assistència valen el doble.",
"Amb el mercat tancat tampoc es pot vendre ni canviar de capità.",
"Cada victòria suma punts: 12 la primera, 13 la segona seguida, 14 la tercera…",
"Cada derrota d’un jugador resta 4 punts: vigila amb els equips que no passen per un bon moment.",
"La ratxa és or: a partir de la 2a victòria seguida, cada victòria suma 1 punt més.",
"L’entrenador tria 3 destacats per equip: el 1r suma +7 punts, el 2n +5 i el 3r +3, encara que l’equip perdi.",
"El capità suma +10 punts extra a l’equip quan guanya. Tria’l amb criteri!",
"Abans del tancament, revisa si el teu capità té un partit amb opcions de victòria.",
"Només compten els punts que genera un jugador mentre és a la teva plantilla.",
"Fitxar un jugador després d’una gran jornada no et dona els punts que ja ha fet.",
"Els entrenadors també sumen punts quan el seu equip guanya, amb bonus per ratxa.",
"El valor de jugadors i entrenadors canvia després de cada jornada segons els resultats.",
"Amb el mercat obert, pots vendre un jugador i recuperar-ne el valor actual.",
"Mira les estadístiques abans de fitxar: toca la targeta del jugador.",
"La gràfica d’evolució del valor t’ajuda a detectar qui puja.",
"La popularitat indica quants equips tenen un jugador: un de poc popular et fa diferent.",
"Els destacats (+7, +5, +3) són l’única manera de sumar punts quan el teu jugador perd.",
"Fitxa abans que un jugador pugi de valor, no després.",
"No gastis tot el pressupost el primer dia: guarda marge per a les oportunitats.",
"Fixa’t en la ratxa actual de cada jugador a la seva fitxa.",
"Un bon entrenador amb ratxa és una inversió rentable.",
"Consulta la pestanya Resultats per veure com van els equips abans de decidir.",
"Els punts s’actualitzen quan l’administrador processa la jornada, un cop entrats els resultats.",
"Toca una targeta per veure estadístiques i gràfiques d’un jugador o entrenador.",
"Pots ordenar la plantilla arrossegant els jugadors (al mòbil, mantén premuda la targeta).",
"A la pista, ☆ fa capità un jugador i 💸 el ven.",
"Un “+” a la pista és un lloc buit: toca’l i aniràs directe al mercat.",
"Al mercat, canvia entre Jugadors i Entrenadors amb les pestanyes de dalt.",
"Fes servir el cercador i el filtre d’equip per trobar jugadors més ràpid.",
"A Classificació, la teva fila porta l’etiqueta TU.",
"A Equips veuràs tots els integrants de cada equip i els seus partits guanyats.",
"Pots posar nom al teu equip des de Plantilla (✏️ Nom de l’equip).",
"Si tens dubtes, el botó ❓ Guia et torna a explicar tot el joc.",
"Afegeix la web a la pantalla d’inici del mòbil i accedeix-hi com si fos una app.",
"La classificació es mou cada jornada: encara ets a temps de remuntar!",
"Els tres primers de la classificació s’emporten les medalles 🥇🥈🥉.",
"Cada jornada és una nova oportunitat: revisa la teva plantilla abans de cada tancament.",
"Comparteix el joc amb la família i els amics del club i competiu junts!",
"Anima l’equip als partits: els resultats reals són els que fan pujar els punts. 🏀",
"Una bona estratègia de pronòstics i d’assistència pot marcar la diferència entre els primers.",
"Si canvies de capità, fes-ho abans que tanqui el mercat.",
"Només sumen punts els jugadors dels equips que tenen resultat registrat a la jornada.",
"Vés a veure un partit del club i escaneja el QR de la taula: +3 punts per partit!",
"El QR de la taula canvia cada pocs segons: s’ha d’escanejar al pavelló.",
"Gràcies per jugar! Que guanyi el millor estrateg. 🏆"
];
let tipOrder=[], tipIdx=0;
function tipPool(){ const closed=marketClosed(); return TIPS.filter(t=>!/^[oc]\|/.test(t)||(t[0]==='o'&&!closed)||(t[0]==='c'&&closed)).map(t=>t.replace(/^[oc]\|/,'')); }
function nextTip(){
  const el=$('tipText'), box=$('tipStrip'); if(!el||document.hidden) return;
  const pool=tipPool(); if(!pool.length) return;
  if(tipIdx>=tipOrder.length||tipOrder.length!==pool.length){ tipOrder=[...pool].sort(()=>Math.random()-.5); tipIdx=0; }
  const txt=tipOrder[tipIdx++]; box.classList.add('out');
  setTimeout(()=>{ el.textContent=txt; box.classList.remove('out'); }, el.textContent?350:0);
}
setTimeout(nextTip,300); setInterval(nextTip,TIP_MS);

/* ===== PARTITS, TAULA I QR ===== */
(function(){ const m=location.hash.match(/att=([\w.-]+)/); if(m){ sessionStorage.setItem('pendingAtt',m[1]); history.replaceState(null,'',location.pathname+location.search); } })();
const fmtMatch=m=>`${ymdDate(m.match_date,'12:00').toLocaleDateString('ca-ES',{weekday:'long',day:'numeric',month:'long'})} · ${String(m.start_time).slice(0,5)}`;
function nextSaturday(){ const d=new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate()+((6-d.getDay()+7)%7)); return d.toISOString().slice(0,10); }
function attModal(){
  let m=$('attModal');
  if(!m){ m=document.createElement('div'); m.id='attModal'; m.className='st-modal'; document.body.appendChild(m);
    m.addEventListener('click',e=>{ if(e.target===m||e.target.closest('.st-close')||e.target.closest('[data-close]')) closeAtt(); }); }
  m.classList.add('open'); document.body.style.overflow='hidden'; return m;
}
function closeAtt(){ const m=$('attModal'); if(m){ if(m._stop) m._stop(); m._stop=null; m.classList.remove('open'); } document.body.style.overflow=''; }
async function redeemToken(token,teamId){
  const r=await rpc('redeem_attendance',{p_token:token,p_team_id:Number(teamId)<0?0:Number(teamId)}), t=await r.text();
  if(!r.ok){ let msg=t; try{msg=JSON.parse(t).message||t;}catch{} return {ok:false,msg}; }
  try{ return {ok:true,...JSON.parse(t)}; }catch{ return {ok:true}; }
}
function showAttResult(res){
  const m=attModal(); if(m._stop){ m._stop(); m._stop=null; }
  m.innerHTML=res.ok
   ?`<div class="st-card tour"><button class="st-close" aria-label="Tancar">✕</button><div class="tour-hero">✅</div><h3>S’ha escanejat correctament!</h3><p style="text-align:center;font-size:1.1rem"><b>+${res.points||3} punts</b> per al teu equip${res.double?' <b>⭐ (partit x2!)</b>':''}</p>${res.bonus?`<p style="text-align:center">🔥 Ratxa de ${res.streak} setmanes: <b>+${res.bonus} punts extra</b></p>`:(res.streak>=2?`<p style="text-align:center">🔥 Portes ${res.streak} setmanes seguides veient partits</p>`:'')}${res.team?`<p style="text-align:center">🏀 ${escapeHtml(res.team)}${res.rival?' vs '+escapeHtml(res.rival):''}</p>`:''}<div class="tour-nav"><button class="primary" data-close="1" style="margin:auto">Perfecte!</button></div></div>`
   :`<div class="st-card tour"><button class="st-close" aria-label="Tancar">✕</button><div class="tour-hero">⚠️</div><h3>No s’ha pogut registrar</h3><p style="text-align:center">${escapeHtml(res.msg||'Error desconegut.')}</p><div class="tour-nav"><button class="secondary" data-close="1">Tancar</button><button class="primary" id="scanAgain">Tornar a provar</button></div></div>`;
  if(res.ok){ confetti(); loadData(); } else { const b=$('scanAgain'); if(b) b.onclick=openScanner; }
}
function pickAttTeam(){
  return new Promise(resolve=>{
    const m=attModal(); let last=''; try{ last=localStorage.getItem('attTeam')||''; }catch{}
    const opts=(state.teams||[]).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'ca')).map(t=>`<option value="${escapeHtml(t.id)}"${String(t.id)===last?' selected':''}>${escapeHtml(t.name)}</option>`).join('');
    m.innerHTML=`<div class="st-card tour"><button class="st-close" aria-label="Tancar">✕</button><div class="tour-hero">🏀</div><h3>De quin equip ets?</h3><p class="st-empty">Els punts d’assistència també compten per a la classificació d’afició dels equips del club. Si no ets de cap equip, tria <b>Extern</b>: sumes els teus punts igual, però no compta per a cap equip.</p><select id="attTeamSel" style="width:100%;padding:12px;font-size:1rem;margin:10px 0"><option value="">— Tria el teu equip —</option>${opts}<option value="ext"${last==='ext'?' selected':''}>🌍 Extern (no sóc de cap equip del club)</option></select><div class="tour-nav"><button class="secondary" data-close="1">Cancel·lar</button><button class="primary" id="attTeamOk">Continuar</button></div></div>`;
    m._stop=()=>resolve(null);
    $('attTeamOk').onclick=()=>{ const v=$('attTeamSel').value; if(!v){ alert('Cal triar un equip o “Extern”.'); return; } try{ localStorage.setItem('attTeam',v); }catch{} m._stop=null; resolve(v==='ext'?-1:Number(v)); };
  });
}
function redeemPending(){ const t=sessionStorage.getItem('pendingAtt'); if(!t) return; sessionStorage.removeItem('pendingAtt'); pickAttTeam().then(tid=>{ if(!tid) return closeAtt(); return redeemToken(t,tid).then(showAttResult); }); }
async function openScanner(){
  const tid=await pickAttTeam(); if(!tid){ closeAtt(); return; }
  const m=attModal();
  m.innerHTML=`<div class="st-card tour"><button class="st-close" aria-label="Tancar">✕</button><h3>Escaneja el QR</h3><p class="st-empty" id="scanMsg">Apunta la càmera al QR que hi ha a la taula del partit.</p><div class="scan-box"><video id="scanVideo" playsinline muted></video><div class="scan-frame"></div></div><p class="st-empty">També pots escanejar-lo amb la càmera normal del mòbil.</p></div>`;
  const msg=t=>{ const e=$('scanMsg'); if(e) e.textContent=t; };
  if(typeof jsQR==='undefined'||!navigator.mediaDevices?.getUserMedia) return msg('No es pot obrir l’escàner en aquest dispositiu. Escaneja el QR amb la càmera normal del mòbil.');
  let stream, alive=true;
  m._stop=()=>{ alive=false; if(stream) stream.getTracks().forEach(t=>t.stop()); };
  try{ stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false}); }
  catch{ return msg('No s’ha pogut accedir a la càmera. Permet-ne l’accés al navegador o escaneja el QR amb la càmera normal del mòbil.'); }
  if(!alive){ m._stop(); return; }
  const v=$('scanVideo'); v.srcObject=stream; await v.play().catch(()=>{});
  const c=document.createElement('canvas'), x=c.getContext('2d',{willReadFrequently:true});
  (function tick(){
    if(!alive) return;
    if(v.videoWidth){ const k=Math.min(1,640/v.videoWidth); c.width=Math.round(v.videoWidth*k); c.height=Math.round(v.videoHeight*k); x.drawImage(v,0,0,c.width,c.height);
      const q=jsQR(x.getImageData(0,0,c.width,c.height).data,c.width,c.height,{inversionAttempts:'dontInvert'});
      if(q&&q.data){ const t=(q.data.match(/att=([\w.-]+)/)||q.data.match(/^(\d+\.\d+\.[0-9a-f]{16})$/)||[])[1];
        if(t){ alive=false; m._stop(); msg('Comprovant…'); redeemToken(t,tid).then(showAttResult); return; } msg('Aquest QR no és de cap partit del club.'); } }
    requestAnimationFrame(tick);
  })();
}
async function loadAttStats(){
  const el=$('attStats'); if(!el) return; const r=await api('match_attendance?select=points'); if(!r.ok) return;
  const a=await r.json(), n=a.length, s=a.reduce((t,x)=>t+Number(x.points||0),0);
  el.textContent=n?`Has registrat ${n} ${n===1?'partit':'partits'} · +${s} punts`:'';
}
let _isClub=null;
async function isClubAccount(){ if(_isClub!==null) return _isClub; try{ const me=state.session?.user?.id; if(!me){ return false; } const r=await api(`club_accounts?user_id=eq.${encodeURIComponent(me)}&select=user_id`); _isClub=r.ok?((await r.json()).length>0):false; }catch{ _isClub=false; } return _isClub; }
async function loadTableDuty(){
  const me=state.session?.user?.id; if(!me||!$('tableTab')) return;
  const from=new Date(Date.now()-864e5).toISOString().slice(0,10);
  const club=await isClubAccount();
  const [a,b]=await Promise.all([club?api(`club_matches?match_date=gte.${from}&venue=eq.home&select=id,match_date,start_time,real_team_id,rival,double_points`):api(`match_tables?user_id=eq.${me}&select=match_id,club_matches!inner(id,match_date,start_time,real_team_id,rival)&club_matches.match_date=gte.${from}`),api(`table_people?user_id=eq.${me}&select=user_id`)]);
  const rows=a.ok?await a.json():[], isP=club||(b.ok&&(await b.json()).length>0);
  state.myMatches=[...new Map((club?rows:rows.map(r=>r.club_matches)).filter(Boolean).map(m=>[m.id,m])).values()].sort((p,q)=>(p.match_date+p.start_time).localeCompare(q.match_date+q.start_time));
  $('tableTab').style.display=(state.myMatches.length||isP)?'':'none';
  $('tableList').innerHTML=state.myMatches.map(m=>`<div class="mg-row"><b style="flex:1 1 200px">${escapeHtml(fmtMatch(m))}<br><small>🏀 ${escapeHtml(teamName(m.real_team_id))}${m.rival?' vs '+escapeHtml(m.rival):''}</small></b><button class="primary" data-qr="${m.id}">Mostrar QR</button></div>`).join('')||(club?'<p>De moment no hi ha cap partit programat.</p>':'<p>De moment no tens cap partit assignat aquest cap de setmana.</p>');
}
async function openQr(id){
  const m=attModal(); let timer=null, tick=null, left=20;
  m._stop=()=>{ clearInterval(timer); clearInterval(tick); };
  m.innerHTML=`<div class="st-card tour"><button class="st-close" aria-label="Tancar">✕</button><h3>QR del partit</h3><div id="qrInfo" class="st-empty">Carregant…</div><div class="qr-box" id="qrBox"></div><div class="qr-bar"><i id="qrBar" style="width:100%"></i></div><p class="st-empty">El QR canvia cada pocs segons. Els nens l’han d’escanejar des de l’opció <b>“He vingut a veure un partit”</b>.</p><p id="qrScans" style="text-align:center;font-weight:700"></p></div>`;
  async function refresh(){
    const r=await rpc('get_match_qr',{p_match_id:id}), t=await r.text();
    if(!r.ok){ let msg=t; try{msg=JSON.parse(t).message||t;}catch{} clearInterval(timer); clearInterval(tick); $('qrInfo').textContent='⚠️ '+msg; $('qrBox').style.display='none'; return; }
    const d=JSON.parse(t);
    const qr=qrcode(0,'M'); qr.addData(`${location.origin}${location.pathname}#att=${d.token}`); qr.make(); $('qrBox').innerHTML=qr.createImgTag(8,8);
    $('qrInfo').innerHTML=`🏀 <b>${escapeHtml(d.team||'')}</b>${d.rival?' vs '+escapeHtml(d.rival):''} · ${String(d.time).slice(0,5)}`; $('qrScans').textContent=`👀 ${d.scans} ${Number(d.scans)===1?'persona ha':'persones han'} escanejat`; left=20;
  }
  await refresh(); timer=setInterval(refresh,20000); tick=setInterval(()=>{ left=Math.max(0,left-1); const b=$('qrBar'); if(b) b.style.width=(left/20*100)+'%'; },1000);
}
$('tableList').addEventListener('click',e=>{ const b=e.target.closest('[data-qr]'); if(b) openQr(Number(b.dataset.qr)); });
$('scanBtn').addEventListener('click',openScanner);

async function loadWeek(){
  if(!state.admin||!$('wkList')) return; const d=$('wkDate').value||nextSaturday();
  const mr=await api(`club_matches?match_date=eq.${d}&order=start_time&select=*`), ms=mr.ok?await mr.json():[], ids=ms.map(m=>m.id).join(',');
  let tb=[],at=[]; if(ids){ const [t,a]=await Promise.all([api(`match_tables?match_id=in.(${ids})&select=match_id,user_id`),api(`match_attendance?match_id=in.(${ids})&select=match_id`)]); tb=t.ok?await t.json():[]; at=a.ok?await a.json():[]; }
  const us=state.adminUsers||[], pool=us.filter(u=>u.is_table).length?us.filter(u=>u.is_table):us;
  const opt=sel=>'<option value="">— Ningú —</option>'+pool.map(u=>`<option value="${u.user_id}"${u.user_id===sel?' selected':''}>${escapeHtml(u.username||u.email)}</option>`).join('');
  $('wkTeam').innerHTML=state.teams.map(t=>`<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
  $('wkList').innerHTML=ms.map(m=>{ const u=tb.filter(x=>x.match_id===m.id).map(x=>x.user_id); return `<div class="mg-row" data-mid="${m.id}"><b style="flex:1 1 170px">${String(m.start_time).slice(0,5)} · ${escapeHtml(teamName(m.real_team_id))} vs ${escapeHtml(m.rival||'—')}</b><select class="wk-venue"><option value="home"${m.venue!=='away'?' selected':''}>🏠 Casa</option><option value="away"${m.venue==='away'?' selected':''}>✈️ Fora</option></select><select class="wk-status" title="Estat del partit"><option value="">Estat: automàtic</option><option value="live"${m.status_override==='live'?' selected':''}>🔴 En joc</option><option value="finished"${m.status_override==='finished'?' selected':''}>Acabat</option><option value="suspended"${m.status_override==='suspended'?' selected':''}>⏸️ Suspès</option><option value="cancelled"${m.status_override==='cancelled'?' selected':''}>❌ Anul·lat</option></select>${m.venue==='away'?'':`<select class="wk-t1">${opt(u[0])}</select><select class="wk-t2">${opt(u[1])}</select><button class="primary" data-wk="save">Desar taules</button>`}<button class="secondary danger" data-wk="del">Eliminar</button>${m.venue==='away'?'':`<label style="white-space:nowrap"><input type="checkbox" class="wk-x2" ${m.double_points?'checked':''}> ⭐ x2</label>`}<small>👀 ${at.filter(x=>x.match_id===m.id).length}</small></div>`; }).join('')||'<small>Encara no hi ha partits aquest dia.</small>';
}
if($('wkDate')){
  $('wkDate').value=nextSaturday(); $('wkDate').addEventListener('change',loadWeek);
  $('wkAdd').onclick=async()=>{ const t=$('wkTime').value; if(!t||!$('wkTeam').value) return alert('Cal indicar l’hora i l’equip.'); if(await adminRpc('admin_add_match',{p_date:$('wkDate').value,p_time:t,p_team:Number($('wkTeam').value),p_rival:$('wkRival').value,p_venue:$('wkVenue')?.value||'home'})){ $('wkRival').value=''; setAdminMessage('✅ Partit afegit.'); loadWeek(); loadHomeMatches(); } };
  $('wkList').addEventListener('change',async e=>{
    const vs=e.target.closest('.wk-venue'), ss=e.target.closest('.wk-status');
    if(vs){ const id=Number(vs.closest('.mg-row').dataset.mid); if(vs.value==='away'&&!confirm('Passar el partit a «Fora» esborrarà les taules assignades. Continuar?')){ vs.value='home'; return; } if(await adminRpc('admin_set_match_venue',{p_id:id,p_venue:vs.value})){ loadWeek(); loadHomeMatches(); } return; }
    if(ss){ const id=Number(ss.closest('.mg-row').dataset.mid); if(await adminRpc('admin_set_match_status',{p_id:id,p_status:ss.value||null})){ setAdminMessage('✅ Estat del partit actualitzat.'); loadHomeMatches(); } return; }
    const c=e.target.closest('.wk-x2'); if(!c) return; const id=Number(c.closest('.mg-row').dataset.mid); if(!(await adminRpc('admin_set_match_double',{p_id:id,p_on:c.checked}))){ c.checked=!c.checked; } else { loadHomeMatches(); } });
  $('wkList').addEventListener('click',async e=>{ const b=e.target.closest('[data-wk]'); if(!b) return; const row=b.closest('.mg-row'), id=Number(row.dataset.mid);
    if(b.dataset.wk==='del'){ if(confirm('Eliminar aquest partit i les seves taules?')&&await adminRpc('admin_delete_match',{p_id:id})){ loadWeek(); loadHomeMatches(); } }
    else{ const ids=[...new Set([row.querySelector('.wk-t1').value,row.querySelector('.wk-t2').value].filter(Boolean))]; if(await adminRpc('admin_set_match_tables',{p_match_id:id,p_user_ids:ids})){ alert('✅ Taules desades.'); loadWeek(); } } });
}

/* ===== PARTITS A CASA D'AQUESTA JORNADA (INICI) ===== */
const madridToday=()=>{ try{ const p={}; new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).forEach(x=>p[x.type]=x.value); return `${p.year}-${p.month}-${p.day}`; }catch{ return new Date().toISOString().slice(0,10); } };
const ymdDate=(d,t)=>{ const [y,m,da]=String(d).split('-').map(Number), [hh,mm]=String(t||'12:00').split(':').map(Number); return new Date(y,(m||1)-1,da||1,hh||0,mm||0); };
function weekRange(){
  const d=new Date(madridToday()+'T12:00:00Z'), dow=(d.getUTCDay()+6)%7;
  const mon=new Date(d); mon.setUTCDate(d.getUTCDate()-dow); const sun=new Date(mon); sun.setUTCDate(mon.getUTCDate()+6);
  return [mon.toISOString().slice(0,10),sun.toISOString().slice(0,10)];
}
async function loadHomeMatches(){
  if(!$('homeMatches')) return; const [a,b]=weekRange(); state.homeRange=[a,b];
  try{
    const base=`club_matches?match_date=gte.${a}&match_date=lte.${b}&order=match_date,start_time&select=`;
    let r=await api(base+'id,match_date,start_time,real_team_id,rival,double_points,venue,status_override');
    if(!r.ok) r=await api(base+'id,match_date,start_time,real_team_id,rival,double_points');   /* encara sense pas 21 */
    if(!r.ok) r=await api(base+'id,match_date,start_time,real_team_id,rival');                 /* encara sense pas 20 */
    if(!r.ok) throw new Error((await r.text()).slice(0,140));
    state.homeMatches=await r.json(); state.homeError=null;
  }catch(e){ state.homeMatches=null; state.homeError=e.message||'Error de connexió'; }
  renderHomeMatches();
}
function matchState(m){
  const o=m.status_override; if(o==='cancelled'||o==='suspended'||o==='finished'||o==='live') return o;
  const st=ymdDate(m.match_date,m.start_time).getTime(), now=Date.now();
  return now>=st+72e5?'finished':now>=st?'live':'scheduled';
}
const MS_BADGE={live:'<span class="hm-badge live">🔴 En joc</span>',finished:'<span class="hm-badge off">Acabat</span>',suspended:'<span class="hm-badge" style="background:#b7791f">⏸️ Suspès</span>',cancelled:'<span class="hm-badge off" style="background:#9b2c2c;color:#fff">❌ Anul·lat</span>',scheduled:''};
function renderHomeMatches(){
  const box=$('homeMatches'); if(!box||state.homeMatches===undefined) return;
  if(state.homeMatches===null){ box.innerHTML=`<p class="st-empty">No s’han pogut carregar els partits. <a href="#" id="hmRetry">Tornar-ho a provar</a><br><small>${escapeHtml(state.homeError||'')}</small></p>`; const rt=$('hmRetry'); if(rt) rt.onclick=e=>{ e.preventDefault(); box.innerHTML='<p class="st-empty">Carregant partits…</p>'; loadHomeMatches(); }; return; }
  if(!state.homeMatches.length){ const [ra,rb]=state.homeRange||weekRange(), f=s=>s.slice(8)+'/'+s.slice(5,7); box.innerHTML=`<p class="st-empty">Encara no hi ha partits publicats per aquesta jornada (del ${f(ra)} al ${f(rb)}).</p>`; return; }
  const today=madridToday(), days=[...new Set(state.homeMatches.map(m=>m.match_date))];
  box.innerHTML=`<p class="st-empty" style="margin:-4px 0 6px">🏠 Casa · ✈️ Fora</p>`+days.map(d=>{
    const ms=state.homeMatches.filter(m=>m.match_date===d);
    const title=ymdDate(d,'12:00').toLocaleDateString('ca-ES',{weekday:'long',day:'numeric',month:'long'});
    return `<div class="hm-day${d===today?' today':''}"><b>${escapeHtml(title)}</b>${d===today?'<span class="hm-badge">Avui</span>':''}</div>`+ms.map(m=>{
      const stt=matchState(m), away=m.venue==='away', dead=stt==='cancelled'||stt==='suspended';
      return `<div class="hm-row${stt==='finished'||stt==='cancelled'?' done':''}"><span class="hm-time">${String(m.start_time).slice(0,5)}</span><span class="hm-match" style="${stt==='cancelled'?'text-decoration:line-through':''}">${away?'✈️':'🏠'} <b>${escapeHtml(teamName(m.real_team_id))}</b>${m.rival?' <small>'+(away?'@ ':'vs ')+escapeHtml(m.rival)+'</small>':''}</span>${m.double_points&&!away&&!dead?'<span class="hm-badge" style="background:#f6a21a;color:#2a1a00">⭐ x2</span>':''}${MS_BADGE[stt]||''}</div>`;
    }).join('');
  }).join('');
}
setInterval(renderHomeMatches,60000);


/* ===== Notificacions push ===== */
const VAPID_PUBLIC='BNMRPj_EIlmIRcPEIv_TIZ9twNvGMhyyj-K4xQtMTMPSn6ETEOCgw-g0fmeV0IZvfGGexFsYk-uC_iUq8g7ZJ3s';
const PUSH_KINDS=[['market','⏳ El mercat tanca aviat'],['round','📊 Jornada processada'],['announce','📢 Avisos del club'],['match','🏀 Partits a casa'],['table','📋 Taula (assignació i recordatori)'],['rank','📉 M’han superat a la classificació']];
function b64ToU8(b){ const s=(b+'='.repeat((4-b.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/'), r=atob(s), u=new Uint8Array(r.length); for(let i=0;i<r.length;i++) u[i]=r.charCodeAt(i); return u; }
function pushSupport(){
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const standalone=!!(window.navigator.standalone||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches));
  if('serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window) return {ok:true};
  return {ok:false, why:(ios&&!standalone)?'ios':'unsupported'};
}
async function pushGetSub(){ try{ const reg=await navigator.serviceWorker.getRegistration('sw.js')||await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; return {reg, sub:await reg.pushManager.getSubscription()}; }catch(e){ return {reg:null, sub:null}; } }
function pushCheckedKinds(){ const l=[...document.querySelectorAll('#pushKinds input:checked')].map(i=>i.value); return l; }
async function renderPush(){
  const card=$('pushCard'); if(!card) return;
  const sup=pushSupport(); card.style.display='';
  const info=$('pushInfo'), btn=$('pushBtn'), kinds=$('pushKinds'), test=$('pushTest'), off=$('pushOff');
  if(!sup.ok){
    btn.style.display='none'; kinds.style.display='none'; test.style.display='none'; off.style.display='none'; { const st=$('pushState'); if(st){ st.textContent='No disponible'; st.className='pm-st'; } }
    info.innerHTML=sup.why==='ios'?'A l’iPhone/iPad, per rebre notificacions primer cal <b>afegir aquesta web a la pantalla d’inici</b>: a Safari toca <b>Compartir</b> → <b>Afegeix a la pantalla d’inici</b>, i obre-la des de la nova icona. Després, torna aquí i activa-les (cal iOS 16.4 o superior).':'Aquest navegador no admet notificacions. Prova amb Chrome (Android/ordinador) o amb Safari afegint la web a la pantalla d’inici.';
    return;
  }
  if(Notification.permission==='denied'){
    btn.style.display='none'; kinds.style.display='none'; test.style.display='none'; off.style.display='none';
    info.textContent='Has bloquejat les notificacions d’aquesta web. Per activar-les, permet-les als ajustos del navegador (permisos del lloc) i recarrega la pàgina.';
    return;
  }
  const {sub}=await pushGetSub();
  let kindsSel=PUSH_KINDS.map(k=>k[0]);
  if(sub){
    try{ const r=await api(`push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}&select=kinds`); const j=r.ok?await r.json():[]; if(j[0]) kindsSel=j[0].kinds||[]; else { const jj=sub.toJSON(); await rpc('push_save_subscription',{p_endpoint:jj.endpoint,p_p256dh:jj.keys.p256dh,p_auth:jj.keys.auth,p_kinds:kindsSel}); } }catch(e){}
  }
  kinds.innerHTML=PUSH_KINDS.map(([k,l])=>`<label class="push-k"><input type="checkbox" value="${k}" ${kindsSel.includes(k)?'checked':''}> ${l}</label>`).join('');
  kinds.style.display=sub?'':'none'; test.style.display=sub?'':'none'; off.style.display=sub?'':'none';
  btn.style.display=sub?'none':'';
  { const st=$('pushState'); if(st){ st.textContent=sub?'Activades':'Desactivades'; st.className='pm-st'+(sub?' on':''); } }
  info.textContent=sub?'✅ Notificacions activades en aquest dispositiu. Tria quins avisos vols rebre:':'Rep avisos al mòbil o a l’ordinador: quan tanca el mercat, quan es processa la jornada, partits a casa, taula i més.';
  kinds.querySelectorAll('input').forEach(i=>i.onchange=async()=>{ try{ await rpc('push_set_kinds',{p_endpoint:sub.endpoint,p_kinds:pushCheckedKinds()}); }catch(e){} });
}
async function pushEnable(){
  try{
    const reg=await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){ alert('Sense permís no podem enviar-te notificacions.'); renderPush(); return; }
    const sub=(await reg.pushManager.getSubscription())||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(VAPID_PUBLIC)});
    const j=sub.toJSON();
    const r=await rpc('push_save_subscription',{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth,p_kinds:PUSH_KINDS.map(k=>k[0])});
    if(!r.ok) throw new Error((await r.text()).slice(0,160));
    await renderPush();
    alert('✅ Notificacions activades. Prem «Enviar una prova» per comprovar-ho.');
  }catch(e){ alert('⚠️ No s’han pogut activar: '+(e.message||e)); }
}
async function pushDisable(){
  try{ const {sub}=await pushGetSub(); if(sub){ try{ await rpc('push_remove_subscription',{p_endpoint:sub.endpoint}); }catch(e){} await sub.unsubscribe(); } }catch(e){}
  renderPush();
}
async function pushDetach(){ try{ if(!('serviceWorker' in navigator)) return; const reg=await navigator.serviceWorker.getRegistration('sw.js'); const sub=reg&&await reg.pushManager.getSubscription(); if(sub) await rpc('push_remove_subscription',{p_endpoint:sub.endpoint}); }catch(e){} }
async function pushTest(){
  try{ const r=await rpc('push_test',{}); if(!r.ok) throw new Error((await r.text()).slice(0,160)); alert('Prova enviada. Hauria d’arribar en menys d’un minut.'); }catch(e){ alert('⚠️ '+(e.message||e)); }
}
function initPush(){
  try{
    if($('pushBtn')&&!$('pushBtn').dataset.bound){ $('pushBtn').dataset.bound='1'; $('pushBtn').onclick=pushEnable; $('pushOff').onclick=pushDisable; $('pushTest').onclick=pushTest; }
    if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
    renderPush();
  }catch(e){ console.warn('push',e); }
}


/* ===== Instal·lar l'app (PWA) ===== */
let _installEv=null;
function renderInstall(){
  const card=$('installCard'); if(!card) return;
  const standalone=!!(window.navigator.standalone||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches));
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  if(standalone){ card.style.display='none'; return; }
  if(_installEv){ card.style.display=''; $('installInfo').textContent='Tingues el Fantasy a la pantalla d’inici, com una app, a pantalla completa.'; $('installBtn').style.display=''; }
  else if(ios){ card.style.display=''; $('installInfo').innerHTML='Per tenir-la com a app: toca <b>Compartir</b> (el quadrat amb la fletxa) a Safari i tria <b>Afegeix a la pantalla d’inici</b>. Això també és necessari per rebre notificacions a l’iPhone.'; $('installBtn').style.display='none'; }
  else card.style.display='none';
}
window.addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); _installEv=e; renderInstall(); });
window.addEventListener('appinstalled',()=>{ _installEv=null; renderInstall(); });
document.addEventListener('click',async e=>{ if(e.target&&e.target.id==='installBtn'&&_installEv){ _installEv.prompt(); try{ await _installEv.userChoice; }catch{} _installEv=null; renderInstall(); } });



/* ===== MISSIONS, RATXA I CONVIDA UN AMIC ===== */
async function loadMissions(){
  const box=$('missionsBox'); if(!box) return;
  try{
    const r=await rpc('get_missions',{}), t=await r.text(); if(!r.ok) throw new Error(t.slice(0,140));
    const d=JSON.parse(t), fm=x=>x.slice(8)+'/'+x.slice(5,7);
    $('missionsSub').textContent=`Setmana del ${fm(d.week_start)} al ${fm(d.week_end)}`;
    const streakTxt=d.streak>0?`<div class="mi-streak">🔥 Ratxa d’assistència: <b>${d.streak}</b> ${d.streak===1?'setmana':'setmanes'} seguides${d.streak_at_risk?' · <b>vés a veure un partit aquesta setmana per no perdre-la!</b>':''}<br><small>+2 punts a les 3 setmanes, +5 a les 5.</small></div>`:`<div class="mi-streak">🔥 Ratxa d’assistència: ves a veure partits setmanes seguides i suma <b>+2</b> (3 setmanes) i <b>+5</b> (5 setmanes).</div>`;
    box.innerHTML=streakTxt+d.missions.map(m=>`<div class="mi-row${m.done?' done':''}"><span class="mi-ic">${m.done?'✅':'⬜'}</span><span class="mi-t">${escapeHtml(m.title)}${m.goal>1?` <small>(${m.prog}/${m.goal})</small>`:''}</span><b>+${m.pts}</b></div>`).join('')+`<small style="display:block;margin-top:6px">Punts extra guanyats en total: <b>${Number(d.bonus_total||0).toFixed(0)}</b></small>`;
    if(state.bonusTotal!==undefined && state.bonusTotal!==d.bonus_total) renderRanking();
    state.bonusTotal=d.bonus_total;
  }catch(e){ box.innerHTML=`<p class="st-empty">No s’han pogut carregar les missions.<br><small>${escapeHtml(e.message||'')}</small></p>`; }
}
async function loadReferral(){
  const box=$('refBox'); if(!box) return;
  try{
    const r=await rpc('get_my_referral',{}), t=await r.text(); if(!r.ok) throw new Error(t.slice(0,140));
    const d=JSON.parse(t), link=`${location.origin}${location.pathname.replace(/index\.html$/,'')}#ref=${d.code}`;
    box.innerHTML=`<p>Convida un amic: quan creï el compte amb el teu codi, <b>tots dos sumeu +5 punts</b>. Màxim ${d.max} amics.</p><div class="ref-code">${escapeHtml(d.code)}</div><div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button class="primary" id="refShare">📤 Compartir</button><button class="secondary" id="refCopy">Copiar codi</button></div><small style="display:block;text-align:center;margin-top:8px">Amics apuntats: <b>${d.invited}/${d.max}</b> · +${Number(d.points||0).toFixed(0)} punts</small>`;
    $('refShare').onclick=async()=>{ const text=`Uneix-te al Fantasy del Club Bàsquet Alella! Fes servir el meu codi ${d.code} i sumem 5 punts cadascú.`; try{ if(navigator.share) await navigator.share({title:'Fantasy Bàsquet Alella',text,url:link}); else { await navigator.clipboard.writeText(text+' '+link); alert('Enllaç copiat!'); } }catch{} };
    $('refCopy').onclick=async()=>{ try{ await navigator.clipboard.writeText(d.code); alert('Codi copiat: '+d.code); }catch{ prompt('El teu codi:',d.code); } };
  }catch(e){ box.innerHTML=`<p class="st-empty">No s’ha pogut carregar el codi d’amic.<br><small>${escapeHtml(e.message||'')}</small></p>`; }
}
(function(){ const m=location.hash.match(/ref=([A-Za-z0-9]{4,10})/); if(m){ try{ localStorage.setItem('refCode',m[1].toUpperCase()); }catch{} history.replaceState(null,'',location.pathname+location.search); } try{ const c=localStorage.getItem('refCode'); if(c&&$('signupRef')) $('signupRef').value=c; }catch{} })();
async function redeemRef(){
  let c=null; try{ c=localStorage.getItem('refCode'); }catch{} if(!c) return;
  try{
    const r=await rpc('redeem_referral',{p_code:c}), t=await r.text();
    try{ localStorage.removeItem('refCode'); }catch{}
    if(r.ok){ confetti(); alert('🤝 Codi d’amic aplicat: +5 punts per a tu i per al teu amic!'); loadMissions(); loadReferral(); renderRanking(); }
  }catch(e){}
}


/* ===== PRONÒSTICS ===== */
async function loadPredictions(){
  const box=$('predBox'); if(!box) return;
  try{
    const r=await rpc('get_predictions',{}), t=await r.text(); if(!r.ok) throw new Error(t.slice(0,140));
    state.pred=JSON.parse(t); renderPredictions();
  }catch(e){ box.innerHTML=`<p class="st-empty">No s’han pogut carregar els pronòstics.<br><small>${escapeHtml(e.message||'')}</small></p>`; }
}
function renderPredictions(){
  const d=state.pred, box=$('predBox'); if(!d||!box) return;
  const when=d.closes_at?fmtData(new Date(d.closes_at)):'quan tanqui el mercat';
  $('predSub').innerHTML=d.closed?'🔒 Pronòstics tancats · es compten quan es processa la jornada':`⏳ Es tanquen ${escapeHtml(when)} (amb el mercat)`;
  if(!d.teams.length){ box.innerHTML='<p class="st-empty">Encara no hi ha equips per pronosticar aquesta jornada.</p>'; return; }
  const vs=m=>m?`${ymdDate(m.date,'12:00').toLocaleDateString('ca-ES',{weekday:'short',day:'numeric'})} · ${String(m.time).slice(0,5)} · ${m.venue==='away'?'✈️ fora':'🏠 casa'}${m.rival?(m.venue==='away'?' @ ':' vs ')+escapeHtml(m.rival):''}`:'';
  box.innerHTML=`<p class="st-empty" style="margin:-4px 0 8px">Pronòstics: <b>${d.count}/${d.max}</b> · +2 per encert, +3 extra si els encertes tots (mínim 3).</p>`+d.teams.map(t=>{
    const res=t.result&&t.pick?(t.result===t.pick?'<span class="hm-badge" style="background:#2f855a">✅ Encert</span>':'<span class="hm-badge" style="background:#9b2c2c">❌ Fallat</span>'):'';
    let ctl='';
    if(!d.closed){
      ctl=`<div class="pr-btns"><button class="pr-b${t.pick==='win'?' on':''}" data-pr-team="${t.team_id}" data-pr-pick="win">✅ Guanya</button><button class="pr-b${t.pick==='loss'?' on loss':''}" data-pr-team="${t.team_id}" data-pr-pick="loss">❌ Perd</button></div>`;
    } else {
      const tot=Number(t.total||0), pw=tot?Math.round(100*Number(t.wins||0)/tot):null;
      ctl=`<div class="pr-closed">${t.pick?`El teu pronòstic: <b>${t.pick==='win'?'✅ Guanya':'❌ Perd'}</b> ${res}`:'<small>No has pronosticat aquest equip</small>'}${pw===null?'<br><small>Ningú l’ha pronosticat</small>':`<div class="st-bar"><i style="width:${pw}%"></i></div><small>${pw}% creu que guanyarà · ${100-pw}% que perdrà (${tot} ${tot===1?'pronòstic':'pronòstics'})</small>`}</div>`;
    }
    return `<div class="pr-row"><div class="pr-t"><b>${escapeHtml(t.name)}</b><small>${vs(t.match)}</small></div>${ctl}</div>`;
  }).join('');
}
if($('predBox')) $('predBox').addEventListener('click',async e=>{
  const b=e.target.closest('[data-pr-team]'); if(!b) return;
  const team=Number(b.dataset.prTeam), pick=b.dataset.prPick, cur=(state.pred?.teams||[]).find(x=>x.team_id===team)?.pick;
  try{ const r=await rpc('save_prediction',{p_team:team,p_pick:cur===pick?null:pick}), t=await r.text(); if(!r.ok){ let m=t; try{m=JSON.parse(t).message||t;}catch{} throw new Error(m); } }
  catch(err){ alert('⚠️ '+err.message); }
  loadPredictions();
});
setInterval(()=>{ if(document.visibilityState==='visible') loadPredictions(); },300000);

/*BOT-ENGINE-START*/
const BOT_CATS=[
 {id:'basic',i:'🎮',t:'Començar'},
 {id:'market',i:'🛒',t:'Mercat'},
 {id:'team',i:'👕',t:'Plantilla'},
 {id:'points',i:'⭐',t:'Punts'},
 {id:'extra',i:'🎯',t:'Punts extra'},
 {id:'rank',i:'🏆',t:'Classificació'},
 {id:'club',i:'🏟️',t:'Partits i taula'},
 {id:'app',i:'📱',t:'App i avisos'},
 {id:'help',i:'🛠️',t:'Problemes'}
];

// c = categoria · q = pregunta · k = paraules clau (català i castellà) · a = resposta · go = pestanya on portar-te · d = línia dinàmica
const BOT_KB=[
/* ---------- COMENÇAR ---------- */
{c:'basic',q:'Què és el Fantasy Bàsquet Alella?',k:'fantasy, que es el fantasy, joc, de que va, explicacio, juego, en que consisteix, objectiu, objetivo',
 a:`És un joc per als socis i les famílies del club. Fitxes <b>jugadors i entrenadors reals</b> del Club Bàsquet Alella i, quan els seus equips <b>guanyen</b>, el teu equip Fantasy suma punts. Qui en té més a la classificació, guanya.`,go:'rules'},
{c:'basic',q:'Com començo a jugar?',k:'comencar, començar, primers passos, empezar, como juego, com es juga, instruccions, guia, tutorial',
 a:`<ol><li>Ves al <b>Mercat</b> i fitxa fins a <b>8 jugadors</b> i <b>2 entrenadors</b> amb els teus 120 M€.</li><li>A <b>Plantilla</b> tria el teu <b>capità</b> (⭐).</li><li>Mira els partits de la setmana a <b>Inici</b> i, si pots, ves a veure'ls: l'assistència també dona punts.</li><li>Cada jornada, els punts es calculen amb els resultats reals.</li></ol><p>Tens una guia pas a pas a <b>Regles → Veure la guia</b>.</p>`,go:'market'},
{c:'basic',q:'Quants jugadors i entrenadors puc tenir?',k:'quants jugadors, plantilla maxima, 8 jugadors, 2 entrenadors, limit, cuantos jugadores, maximo',
 a:`Pots tenir <b>8 jugadors</b> i <b>2 entrenadors</b>. No pots superar aquests límits, però no cal que ho completis tot el primer dia.`,go:'team'},
{c:'basic',q:'Quin pressupost tinc?',k:'pressupost, presupuesto, diners, dinero, milions, 120, euros, budget, M€',
 a:`Comences amb <b>120 M€</b>. Quan fitxes es resta el valor (més un 5% de comissió) i quan vens se't retorna el valor actual. El teu pressupost disponible el veus a la targeta taronja de l'<b>Inici</b>.`,go:'home'},
{c:'basic',q:'Què és una jornada?',k:'jornada, que es una jornada, ronda, semana, setmana, round',
 a:`Una <b>jornada</b> és el període de partits d'una setmana (amb un partit també els divendres). Quan acaba, l'organitzador introdueix els resultats i <b>processa la jornada</b>: és llavors quan se sumen els punts i canvien els valors.`},
{c:'basic',q:'Com em registro o entro a l\'app?',k:'registrar, registro, crear compte, cuenta, entrar, login, iniciar sessio, correu, email, alta, usuari',
 a:`A la pantalla d'entrada tria <b>crear compte</b> amb el teu correu i una contrasenya. Després, entra amb aquest mateix correu. Només cal fer-ho una vegada: l'app et recorda al mateix dispositiu.`},
{c:'basic',q:'He oblidat la contrasenya',k:'contrasenya, contraseña, password, oblidat, olvidado, recuperar, no puc entrar, no puedo entrar, canviar contrasenya',
 a:`Si a la pantalla d'entrada hi ha l'opció de recuperar-la, fes-la servir i t'arribarà un correu. Si no et funciona, avisa l'organitzador del club perquè t'ho ajudi a resoldre.`},
{c:'basic',q:'Puc tenir més d\'un equip Fantasy?',k:'dos equips, mes d un equip, varios equipos, segon compte, duplicar, multiple, otro equipo',
 a:`Cada persona té <b>un únic equip Fantasy</b> amb el seu compte. Si algú de casa també vol jugar, que es creï el seu propi compte amb un altre correu.`},
{c:'basic',q:'Puc canviar el nom del meu equip?',k:'nom equip, nombre equipo, canviar nom, renombrar, editar nom, cambiar nombre',
 a:`Sí. A la pestanya <b>Plantilla</b> toca el llapis ✏️ al costat del nom de l'equip, escriu-ne un de nou i desa.`,go:'team'},

/* ---------- MERCAT ---------- */
{c:'market',q:'Com fitxo un jugador o un entrenador?',k:'fitxar, fichar, comprar, afegir, anadir, contractar, fitxatge, fichaje, com compro',
 a:`Ves a <b>Mercat</b>, tria <b>Jugadors</b> o <b>Entrenadors</b> a dalt i prem <b>Fitxar</b> a la targeta. Pots fer servir el cercador i el filtre per equip. A la compra se suma una <b>comissió del 5%</b>.`,go:'market'},
{c:'market',q:'Com venc un jugador?',k:'vendre, vender, vendes, treure, quitar, fora, deixar anar, liberar, vender jugador, 💸',
 a:`A <b>Plantilla</b> prem el botó <b>💸</b> del jugador. Et retornen el <b>valor de mercat actual</b>, <b>sense cap comissió</b>. Recorda que amb el mercat tancat no es pot vendre.`,go:'team'},
{c:'market',q:'Quina comissió hi ha?',k:'comissio, quina comissio, comissio comprar, comissio vendre, comision, 5%, cinc per cent, comissions, cobrar, cobren, fee',
 a:`<b>Comprar</b> té un <b>5% de comissió</b>. <b>Vendre</b> no en té cap (0%).`},
{c:'market',q:'Quants fitxatges puc fer per jornada?',k:'fitxatges jornada, maxim 2, dos fitxatges, limit fitxatges, cuantos fichajes, fichajes por jornada, quantes compres',
 a:`Màxim <b>2 fitxatges per jornada</b>. Si ja n'has fet 2, no podràs fitxar fins a la jornada següent. Els equips nous (fins a 10 fitxatges en total, és a dir, plantilla completa) i els fitxatges abans dels primers resultats no tenen aquest límit.`},
{c:'market',q:'Quan tanca i quan obre el mercat?',k:'mercat tanca, mercado cierra, tancament, cierre, dijous, jueves, divendres, viernes, horari, hora, obre, abre, oberts, obert, tancat, cerrado',
 a:`El mercat <b>tanca cada dijous a les 23:59</b> (perquè els divendres ja hi ha partit) i <b>no s'obre fins que comença la jornada següent</b>. Així ningú fitxa sabent ja els resultats. Tancat, tampoc es pot vendre ni canviar el capità.`,
 d:()=>{ try{ return marketClosed()?`<p>🔒 <b>Ara el mercat està tancat.</b></p>`:`<p>🟢 <b>Ara el mercat està obert</b> i tanca el ${nextThursday().toLocaleDateString('ca-ES',{weekday:'long',day:'numeric',month:'long'})} a les 23:59.</p>`; }catch(e){ return ''; } }},
{c:'market',q:'Puc fitxar dos jugadors del mateix equip?',k:'mateix equip, mismo equipo, repetir equip, repetir, dos del mateix, equip real, un per equip, maxim per equip',
 a:`Sí, amb una condició: pots tenir <b>2 jugadors del mateix equip real</b>, però això només es pot fer <b>amb un sol equip</b>. La resta d'equips, màxim 1 jugador cadascun.`,
 d:()=>{ try{ return new Date()>=new Date('2026-10-05T00:00:00')?`<p>✅ Aquesta norma ja està activa.</p>`:`<p>📅 Entra en vigor <b>el 5 d'octubre</b>. Fins llavors, màxim 1 per equip.</p>`; }catch(e){ return ''; } }},
{c:'market',q:'Per què no puc fitxar?',k:'no puc fitxar, no puedo fichar, error fitxar, no deixa, no deja, bloquejat, bloqueado, no es pot comprar, no funciona fitxar, rebutja',
 a:`Comprova aquests motius, de més a menys habitual:<ul><li>🔒 El <b>mercat està tancat</b> (dijous 23:59 fins a la jornada següent).</li><li>💰 No tens prou <b>pressupost</b> (recorda la comissió del 5%).</li><li>👕 Ja tens <b>8 jugadors</b> (o 2 entrenadors).</li><li>🔁 Ja has fet els <b>2 fitxatges</b> d'aquesta jornada (no val per a equips nous que encara completen plantilla).</li><li>🏀 Ja tens un jugador d'aquell equip (només pots repetir equip una vegada).</li></ul>`},
{c:'market',q:'Per què canvia el valor dels jugadors?',k:'valor, preu, precio, value, puja, baixa, sube, baja, canvi de valor, cotitzacio, valoracio',
 a:`Després de <b>cada jornada</b> el valor de jugadors i entrenadors canvia segons els resultats del seu equip: les victories i les ratxes l'apugen. Així convé fitxar els que estan en forma abans que pugin.`},
{c:'market',q:'Què és la popularitat?',k:'popularitat, popularidad, populars, quants equips el tenen, mes fitxats, mas fichados',
 a:`La <b>popularitat</b> indica <b>quants equips Fantasy tenen</b> un jugador o entrenador. La veus a la seva fitxa (toca la targeta) i a la pestanya Equips.`,go:'clubs'},
{c:'market',q:'Puc veure les estadístiques d\'un jugador?',k:'estadistiques, estadisticas, fitxa, grafica, historial, punts per jornada, evolucio, stats',
 a:`Sí. Toca la <b>targeta</b> d'un jugador o entrenador (no el botó) i s'obre la seva fitxa: punts totals, victòries, ratxa, valor, gràfica d'evolució del valor i punts per jornada.`},

/* ---------- PLANTILLA ---------- */
{c:'team',q:'Què és el capità i com el trio?',k:'capita, capitan, captain, c, estrella, ⭐, triar capita, elegir capitan, +10',
 a:`El <b>capità</b> és el teu jugador clau: cada jornada que el seu equip <b>guanya</b>, el teu equip rep <b>+10 punts extra</b>. Si perd, no hi ha extra. Per triar-lo, a <b>Plantilla</b> toca l'estrella ☆ d'un jugador. Només el pots canviar amb el <b>mercat obert</b>.`,go:'team'},
{c:'team',q:'Puc canviar el capità en qualsevol moment?',k:'canviar capita, cambiar capitan, capita tancat, no puc canviar capita, capita bloquejat',
 a:`Només mentre el <b>mercat està obert</b>. Quan tanca (dijous 23:59) el capità queda fixat fins a la jornada següent.`},
{c:'team',q:'Com ordeno la meva plantilla?',k:'ordenar, arrossegar, arrastrar, moure, mover, drag, posicions, posiciones, pista, alineacio',
 a:`Pots <b>arrossegar</b> els jugadors per ordenar-los al teu gust. Al mòbil, mantén premuda la targeta un moment i arrossega. L'ordre és només visual i no afecta els punts.`,go:'team'},
{c:'team',q:'Què vol dir el + de la plantilla?',k:'lloc buit, hueco, mes, afegir, plus, casella buida, slot',
 a:`És un <b>lloc buit</b>. Si hi toques, et porta al mercat per fitxar-hi algú.`,go:'market'},
{c:'team',q:'Quins punts em compten: els d\'abans de fitxar-lo?',k:'punts abans, mentre es a la plantilla, desde que lo ficho, historic, retroactiu, antes de fichar, compten punts',
 a:`Només compten els punts que genera un jugador o entrenador <b>mentre és a la teva plantilla</b>. Els d'abans de fitxar-lo, o després de vendre'l, no.`},
{c:'team',q:'Els entrenadors també sumen punts?',k:'entrenadors punts, entrenador suma, coach, puntuen, entrenadores',
 a:`Sí. Els <b>entrenadors</b> sumen punts quan el seu equip <b>guanya</b>, amb el bonus de ratxa igual que els jugadors. També tenen un valor que canvia cada jornada.`},

/* ---------- PUNTS ---------- */
{c:'points',q:'Com es guanyen punts?',k:'punts, puntos, com sumo, sumar, puntuacio, puntuacion, guanyar punts, ganar puntos, sistema de punts, resum',
 a:`<ul><li>🏀 <b>Victòria</b> del seu equip: +10 punts (més amb ratxa). <b>Derrota</b>: −4.</li><li>⭐ <b>Destacats</b> de l'entrenador: +7 / +5 / +3.</li><li>🅒 <b>Capità</b>: +10 si el seu equip guanya.</li><li>👀 <b>Anar a veure un partit</b>: +3 (el doble en partits x2).</li><li>🎯 <b>Missions, ratxa d'assistència, pronòstics i amics</b>: punts extra.</li></ul>`,go:'rules'},
{c:'points',q:'Quants punts val una victòria o una derrota?',k:'victoria, derrota, victoria punts, guanya, gana, win, 10 punts, valor victoria, quants punts per guanyar, perd, pierde, quants punts resta, restar, 4 punts, -4, derrota punts',
 a:`Per cada jugador teu: <b>victòria = +10 punts</b> (més si porta <b>ratxa</b>: 11 la 2a victòria seguida, 12 la 3a, 13 la 4a…) i <b>derrota = −4 punts</b>. Els destacats de l'entrenador hi sumen a part (+7 / +5 / +3), també si l'equip perd. Els entrenadors sumen quan el seu equip guanya.`},
{c:'points',q:'Què és la ratxa?',k:'ratxa, racha, victories seguides, consecutives, streak, seguides, 🔥, 2a victoria, segona victoria',
 a:`La <b>ratxa</b> 🔥 compta les victòries <b>seguides</b> d'un equip. A partir de la <b>2a victòria seguida</b>, cada jugador suma 1 punt més per cada victòria consecutiva: <b>10</b> la 1a, <b>11</b> la 2a, <b>12</b> la 3a, <b>13</b> la 4a… També influeix en el valor. Si l'equip perd, la ratxa es reinicia.`},
{c:'points',q:'Què són els jugadors destacats?',k:'destacat, destacats, destacado, destacados, highlight, 7 5 3, tres destacats, mvp, millor jugador, 7 punts, 5 punts, 3 punts, primer segon tercer',
 a:`Després del partit, l'<b>entrenador</b> de cada equip tria fins a <b>3 jugadors destacats, ordenats per importància</b>: el 1r rep <b>+7 punts</b>, el 2n <b>+5</b> i el 3r <b>+3</b>. Els reben encara que l'equip perdi. Sumen al jugador i, per tant, als equips Fantasy que el tinguin.`},
{c:'points',q:'On veig els punts dels entrenadors?',k:'punts entrenadors, puntos entrenadores, quant porta el meu entrenador, punts de l entrenador, entrenador punts',
 a:`A la pestanya <b>Plantilla</b>, a la targeta de cada entrenador (sota els jugadors) hi surt <b>⭐ Punts: X</b>, igual que als jugadors: són els punts totals que ha fet aquell entrenador. Toca la targeta per veure'n les estadístiques jornada a jornada.`,go:'team'},
{c:'points',q:'Hi ha punts negatius?',k:'negatius, negativos, restar, perdre punts, perder puntos, baixar punts, penalitzacio, penalizacion, menys punts, puc tenir punts negatius, sota zero',
 a:`<b>Sí, però només per les derrotes</b>: cada jugador teu que perd resta <b>−4 punts</b>. Els destacats (+7 / +5 / +3) i els punts extra (assistència, missions, pronòstics…) compensen. Per tant, el total d'un equip pot ser negatiu si fitxes jugadors d'equips que perden molt.`},
{c:'points',q:'Quan se sumen els punts?',k:'quan, cuando, actualitzar punts, actualizar, processar jornada, processada, se sumen, no veig punts, tarden, retard, aparece',
 a:`Els punts no es veuen al moment: se sumen quan <b>l'organitzador processa la jornada</b>, després d'introduir tots els resultats reals i els destacats dels entrenadors. Fins llavors, la classificació no es mou.`},
{c:'points',q:'Per què no he sumat punts?',k:'no he sumat, no me han sumado, zero punts, cero puntos, per que no, por que no, falten punts, punts incorrectes, error punts, no compta',
 a:`Possibles motius:<ul><li>⏳ La jornada <b>encara no s'ha processat</b>.</li><li>🏀 El seu equip <b>va perdre</b> (en aquest cas els punts baixen −4, tret que fos destacat).</li><li>🔒 El jugador <b>no era a la teva plantilla</b> quan es va tancar la jornada.</li><li>🧑‍🏫 Els destacats encara no els havia triat l'entrenador.</li></ul><p>Si creus que hi ha un error, digues-ho a l'organitzador amb el nom del jugador i la jornada.</p>`},
{c:'points',q:'Per què el meu jugador té punts però jo no?',k:'jugador te punts, el jugador suma, no suma a mi, punts jugador, punts equip fantasy diferencia',
 a:`Els punts d'un jugador són els que genera <b>ell</b>. Tu només en cobres els que va fer <b>mentre era a la teva plantilla</b>. Si el vas fitxar després, no compten.`},

/* ---------- PUNTS EXTRA ---------- */
{c:'extra',q:'Com sumo punts anant a veure partits?',k:'assistencia, asistencia, anar a veure, ir a ver, partit vist, escanejar, escanear, qr, +3, afició, aficio, veure partit',
 a:`A cada partit, la persona de la <b>taula</b> mostra un <b>QR</b>. Escaneja'l des de l'app: primer <b>tries de quin equip del club ets aficionat</b> en aquell partit i després el codi. Cada partit vist val <b>+3 punts</b>.`,go:'home'},
{c:'extra',q:'Què són els partits x2?',k:'x2, doble, doble de punts, partits dobles, partit x2, ⭐ x2, double, punts dobles',
 a:`Alguns partits (marcats amb <b>⭐ x2</b> al calendari de l'Inici) fan que els punts d'assistència valguin el <b>doble</b>: <b>+6</b> en comptes de +3.`,go:'home'},
{c:'extra',q:'Què és la ratxa d\'assistència?',k:'ratxa assistencia, racha asistencia, setmanes seguides, semanas seguidas, anar cada setmana, constancia, bonus assistencia',
 a:`Si vas a veure com a mínim un partit <b>setmanes seguides</b> (només compten setmanes amb partits al club), guanyes un bonus: <b>+2</b> a la 3a setmana seguida i <b>+5</b> a la 5a. A Inici veus quina ratxa portes.`,go:'home'},
{c:'extra',q:'Com funcionen les missions setmanals?',k:'missions, misiones, mision, repte, reto, tasques, objectius setmanals, mission',
 a:`Cada setmana et proposem <b>3 missions diferents</b> (veure partits, fitxar, triar capità, tenir la plantilla completa…). Cada una val entre <b>1 i 3 punts</b> i es completa sola quan la fas. Les missions <b>canvien cada setmana</b>.`,go:'home'},
{c:'extra',q:'Com convido un amic i quant val?',k:'convidar, invitar, amic, amigo, referral, codi, codigo, convida, convit, referit, portar gent',
 a:`A Inici tens la teva <b>targeta de convidar</b> amb un codi personal. Quan un amic es registra i l'escriu, <b>tots dos guanyeu +5 punts</b>. Pots convidar fins a <b>10 amics</b>.`,go:'home'},
{c:'extra',q:'Què són els pronòstics?',k:'pronostic, pronostico, pronostics, predir, predecir, endevinar, adivinar, predictions, apostes, guanyara perdra, 🔮',
 a:`Cada jornada pots <b>pronosticar</b> fins a <b>5 equips</b> del club: marques si guanyaran o perdran. <b>+2 punts per encert</b> i <b>+3 de plenari</b> si n'encertes tots (amb 3 o més pronòstics). Es tanquen amb el mercat (dijous 23:59) i després es veuen els percentatges de tothom.`,go:'home'},
{c:'extra',q:'Com guanyo més punts? Quines opcions tinc?',k:'mes punts, mas puntos, trucs, consells, estrategia, estrategias, ajuda guanyar, millorar, remuntar, com guanyar el fantasy, tips',
 a:`Combina-ho tot:<ul><li>🏀 Fitxa jugadors d'equips en <b>ratxa</b>.</li><li>🅒 Posa de capità algú d'un equip fort.</li><li>👀 Ves a veure partits (sobretot els <b>x2</b>) i mantén la ratxa d'assistència.</li><li>🎯 Completa les 3 missions de la setmana.</li><li>🔮 Fes els pronòstics abans del dijous.</li><li>🤝 Convida amics (+5 cadascú).</li></ul>`},

/* ---------- CLASSIFICACIÓ ---------- */
{c:'rank',q:'Com funciona la classificació?',k:'classificacio, clasificacion, ranking, posicio, posicion, qui va primer, tabla, taula classificacio, puntuacions, lloc',
 a:`A <b>Classificació</b> veus tots els equips Fantasy ordenats per punts. La teva fila porta l'etiqueta <b>TU</b> i a dalt hi ha la teva posició. 🥇🥈🥉 són els tres primers. Hi ha dues pestanyes: <b>🏆 Fantasy</b> i <b>🏟️ Afició per equips</b>.`,go:'ranking'},
{c:'rank',q:'Què és la classificació d\'afició per equips?',k:'aficio per equips, afició, aficion, equip amb mes aficio, assistencia per equip, quin equip te mes gent, fans',
 a:`És el rànquing dels <b>equips reals del club</b> segons quants partits han anat a veure les persones que els han triat en escanejar el QR. Es veu a <b>Classificació → 🏟️ Afició per equips</b>, i la posició de cada equip també surt a la pestanya <b>Equips</b>.`,go:'ranking'},
{c:'rank',q:'Què són les lligues privades?',k:'lligues, ligas, lliga privada, liga privada, grup, grupo, amics classificacio, familia, classificacio privada, league, competir amb amics',
 a:`Una <b>lliga privada</b> és una classificació només per al teu grup (la família, els amics, l'equip…). Els punts són els mateixos que a la classificació general; només canvia amb qui et compares. Les trobes a <b>Classificació → 👥 Lligues</b>.`,go:'ranking'},
{c:'rank',q:'Com creo una lliga o m\'hi uneixo?',k:'crear lliga, crear liga, unir me, unirme, unir-me lliga, codi lliga, codigo liga, convidar lliga, entrar lliga, nova lliga',
 a:`A <b>Classificació → 👥 Lligues</b>: escriu un nom i prem <b>Crear</b> (et donarà un codi de 6 lletres), o escriu el codi que t'hagin passat i prem <b>Unir-me</b>. També pots tocar <b>Convidar</b> per compartir un enllaç que t'hi uneix directament.`,go:'ranking'},
{c:'rank',q:'Quanta gent pot haver-hi a una lliga? Qui la veu?',k:'quanta gent lliga, maxim lliga, cinc lligues, 30 persones, privacitat lliga, qui veu la lliga, treure algu lliga, sortir lliga, esborrar lliga, limit lligues',
 a:`Fins a <b>30 persones</b> per lliga i <b>5 lligues</b> per persona. Només la veuen els que hi són (cal el codi per entrar). Qui l'ha creat pot <b>treure participants</b> o <b>esborrar-la</b>, i qualsevol pot <b>sortir-ne</b> quan vulgui.`,go:'ranking'},
{c:'rank',q:'Què és el resum de la jornada?',k:'resum, resumen, resum jornada, resumen jornada, equip de la jornada, jugador de la jornada, joia, joya, millor jugador jornada, qui ha guanyat la jornada, novetats jornada',
 a:`Quan l'organitzador <b>processa la jornada</b>, a l'<b>Inici</b> apareix el seu resum: els <b>3 millors equips Fantasy</b> de la jornada, el <b>jugador de la jornada</b>, la <b>joia</b> (el jugador que més punts ha donat per al que valia), els resultats del club i el pronòstic més encertat. Pots veure també les jornades anteriors.`,go:'home'},
{c:'extra',q:'Què són les insígnies?',k:'insignies, insignia, medalles, medallas, logros, trofeus, trofeos, badges, premis petits, reconeixement, aconseguir insignia, desbloquejar',
 a:`Les <b>insígnies</b> són petits reconeixements que es guanyen soles quan fas coses: el primer fitxatge, veure partits, ratxes, missions, pronòstics, convidar amics, ser al podi… <b>No donen punts</b>, però es veuen a l'<b>Inici</b>. Toca una insígnia per saber com aconseguir-la i quant en portes.`,go:'home'},
{c:'rank',q:'Hi ha premis?',k:'premi, premio, premios, regal, guanyador, ganador, que es guanya, recompensa, trofeu',
 a:`Els premis (si n'hi ha) els decideix l'<b>organitzador del club</b>. Pregunta-li directament o mira els avisos del club.`},
{c:'rank',q:'On veig els resultats reals dels partits?',k:'resultats, resultados, marcador, marcadors, resultat, com ha quedat, quant han quedat, score',
 a:`A la pestanya <b>Resultats</b> hi ha els resultats reals de cada jornada. També els veus a l'<b>Inici</b>, al calendari de la setmana.`,go:'results'},
{c:'rank',q:'On veig els equips reals i els seus jugadors?',k:'equips, equipos, equips reals, club, jugadors del club, plantilles reals, entrenadors del club, categories',
 a:`A la pestanya <b>Equips</b> hi ha els equips del club amb els seus integrants i entrenadors, els partits guanyats, la popularitat i la posició a la classificació d'afició.`,go:'clubs'},

/* ---------- PARTITS I TAULA ---------- */
{c:'club',q:'Què surt al calendari de l\'Inici?',k:'calendari, calendario, partits setmana, partidos semana, inici, home, agenda, proxims partits, proximos partidos, casa, fora, visitant, local',
 a:`Al tauler d'<b>Inici</b> hi ha els partits de la setmana, tant els de <b>casa 🏠</b> com els de <b>fora ✈️</b>. Cada partit mostra el seu estat, i els marcats amb <b>⭐ x2</b> donen el doble de punts d'assistència.`,go:'home'},
{c:'club',q:'Què vol dir en joc, acabat, suspès o anul·lat?',k:'estat partit, estado partido, en joc, en juego, acabat, terminado, suspes, suspendido, anullat, cancelado, aplazado, badges, etiquetes',
 a:`Són els estats d'un partit:<ul><li>🔴 <b>En joc</b>: s'està disputant.</li><li><b>Acabat</b>: el partit ja ha acabat.</li><li>⏸️ <b>Suspès</b>: s'ha interromput.</li><li>❌ <b>Anul·lat</b>: no es juga, i no compta per als pronòstics.</li></ul><p>Normalment es calculen sols segons l'hora del partit, i l'administrador els pot canviar si passa alguna cosa extraordinària.</p>`},
{c:'club',q:'Soc entrenador: com destaco jugadors?',k:'entrenador destacar, destacar jugadors, panell entrenador, panel entrenador, soc entrenador, triar destacats, coach panel, escollir destacats',
 a:`Si el teu compte està vinculat com a entrenador, a la pestanya <b>📋 Taula</b> veuràs el <b>🧑‍🏫 Panell d'entrenador</b>. Quan ja hi ha el <b>resultat de l'equip</b>, tria fins a <b>3 jugadors per ordre d'importància</b> (7 / 5 / 3 punts) i desa. Es pot canviar fins que l'organitzador processi la jornada.`},
{c:'club',q:'No em surt el panell d\'entrenador',k:'no surt panell, no veig panell entrenador, no aparece panel, falta panell, vincular entrenador, no soc vinculat',
 a:`La pestanya Taula i el panell només apareixen si el teu compte està <b>vinculat a un entrenador</b> (o tens taula assignada). Si ho ets i no el veus, passa-li el teu correu a l'organitzador perquè et vinculi. Si has penjat una versió nova de l'app, recarrega la pàgina per actualitzar-la.`},
{c:'club',q:'Com funciona el QR de la taula?',k:'taula, mesa, acta, mostrar qr, qr taula, generar qr, taula partit, fer taula, oficial de taula, codi qr',
 a:`Si fas l'<b>acta</b> d'un partit, a la pestanya <b>Taula</b> hi surten els teus partits. Toca <b>Mostrar QR</b> i deixa que els assistents l'escanegin amb l'app. Cada partit té <b>2 llocs de taula</b>.`},
{c:'club',q:'No puc escanejar el QR',k:'escanejar no funciona, no escaneja, no puc escanejar, camara, càmera, camera, permisos, qr no va, error qr, no lee qr',
 a:`Prova això:<ul><li>📷 Dona <b>permís de càmera</b> a l'app o al navegador.</li><li>💡 Enfoca bé el QR amb prou llum, sense reflexos.</li><li>🏟️ Recorda <b>triar primer l'equip</b> del desplegable.</li><li>🔁 Cada partit només es pot comptar <b>una vegada</b>.</li><li>⏱️ El QR de la taula només és vàlid per a aquell partit.</li></ul>`},
{c:'club',q:'Per què em demana triar un equip abans d\'escanejar?',k:'triar equip escanejar, desplegable, selector equip, quin equip, escollir equip qr, seleccionar equip',
 a:`Perquè així sabem de quin equip ets aficionat aquell dia. Amb això es fa el rànquing <b>🏟️ Afició per equips</b>, que mostra quins equips del club tenen més gent animant-los.`},
{c:'club',q:'Què és el compte "Basquet Alella"?',k:'basquet alella compte, compte club, usuari club, cuenta club, administrador club',
 a:`És el compte oficial del club: no juga i no surt a la classificació. Serveix per gestionar el joc, ocupar sempre la taula dels partits i destacar jugadors de tots els equips.`},

/* ---------- APP I AVISOS ---------- */
{c:'app',q:'Com instal·lo l\'app al mòbil?',k:'instalar, instal·lar, app, aplicacio, descarregar, descargar, icona, icono, pantalla inici, afegir pantalla, android, iphone, ios, pwa',
 a:`<b>Android (Chrome):</b> obre la web, prem el menú ⋮ i tria <i>Instal·la l'app</i> (o fes servir la targeta d'Instal·lar que surt a Inici).<br><b>iPhone (Safari):</b> prem <i>Compartir</i> ⬆️ i tria <i>Afegeix a pantalla d'inici</i>.<br>Quedarà amb la icona verda del club, com una app més.`,go:'home'},
{c:'app',q:'Hi ha notificacions?',k:'notificacions, notificaciones, avisos, avisar, push, alertes, alertas, notificar, recordatori, recordatorio, activar avisos, no arriben notificacions',
 a:`De moment l'app <b>no envia notificacions</b>. Per estar al dia, mira la franja del mercat i el calendari de l'<b>Inici</b>, on surten el compte enrere del tancament i els partits de la setmana.`,go:'home'},
{c:'app',q:'On trobo la guia de com es juga?',k:'guia, tour, tutorial, ajuda, ayuda, com funciona tot, manual, explicacio, instruccions',
 a:`A <b>Regles → ❓ Veure la guia</b> tens una guia pas a pas de tot el joc. A la pestanya Regles també hi ha un resum de totes les normes.`,go:'rules'},
{c:'app',q:'Quines són totes les regles?',k:'regles, reglas, normes, normas, reglament, reglamento, resum regles, condicions',
 a:`Resum:<ul><li>💰 120 M€ · 👕 8 jugadors + 🧑‍🏫 2 entrenadors.</li><li>🛒 Compra amb 5% de comissió; venda sense.</li><li>🔁 Màxim 2 fitxatges per jornada (sense límit mentre completes la plantilla d'un equip nou).</li><li>🏀 Màxim 1 jugador per equip real (2 d'un sol equip des del 5/10).</li><li>🔒 Mercat tancat de dijous 23:59 fins a la jornada següent.</li><li>⭐ Victòria +10 (+1 per ratxa), derrota −4, destacats 7/5/3, capità +10, assistència +3.</li></ul>`,go:'rules'},
{c:'app',q:'És segur? Quines dades guardeu?',k:'privacitat, privacidad, dades, datos, seguretat, seguridad, rgpd, proteccio dades, privat, menors, nens',
 a:`Només es guarda el que cal per jugar: el teu correu, el nom del teu equip Fantasy i la teva activitat al joc (fitxatges, assistències, pronòstics). Per a qualsevol dubte sobre les teves dades, parla amb l'organitzador del club.`},

/* ---------- PROBLEMES ---------- */
{c:'help',q:'L\'app no es veu actualitzada o falta alguna cosa',k:'no s actualitza, no se actualiza, versio antiga, versión antigua, no surt, no apareix, no apareix res, falta, actualitzar, recarregar, refrescar, cache, novetats',
 a:`Segurament el navegador té la versió antiga. Prova:<ol><li>Tanca l'app i torna-la a obrir.</li><li>Al navegador, recarrega amb força (a l'ordinador <b>Ctrl+Maj+R</b>; al mòbil, tanca la pestanya i reobre-la).</li><li>Mira el peu de pàgina: ha de dir <b>"pàgina vN · codi vN"</b> amb el mateix número als dos.</li></ol>Si els números no coincideixen, la pàgina encara no s'ha actualitzat del tot.`},
{c:'help',q:'Tinc un error o alguna cosa no funciona',k:'error, fallo, bug, no funciona, no va, falla, problema, trencat, roto, no carrega, no carga, pantalla blanca, es queda penjat, colgado',
 a:`Prova primer de <b>recarregar</b> la pàgina i tancar i tornar a entrar. Si continua, envia a l'organitzador una captura de pantalla amb el missatge d'error i digues-li què estaves fent.`},
{c:'help',q:'Puc recuperar un jugador que he venut?',k:'recuperar jugador, desfer venda, deshacer venta, em penedeixo, me arrepiento, tornar a fitxar, vender por error, venut per error',
 a:`No es pot desfer una venda, però, si el mercat és obert, el pots tornar a <b>fitxar</b> pagant el seu valor actual més la comissió del 5%. Compta com un fitxatge normal.`},
{c:'help',q:'Qui m\'ajuda si no trobo la resposta?',k:'contacte, contacto, organitzador, organizador, ajuda humana, ajuda personal, parlar amb algu, hablar, soporte, suport, dubte, pregunta, no trobo',
 a:`Parla amb l'<b>organitzador del Fantasy</b> del club (per exemple, al pavelló o pel grup del club). Si pots, explica-li què intentaves fer i què t'ha sortit.`},

/* ---------- XARRADA ---------- */
{c:'basic',hide:true,q:'Hola',k:'hola, bon dia, bona tarda, bona nit, hello, hi, bones, buenas, ei, ey',
 a:`Hola! 👋 Soc l'assistent del Fantasy. Pregunta'm el que vulguis sobre les regles, el mercat, els punts o l'app.`},
{c:'basic',hide:true,q:'Gràcies',k:'gracies, gracias, merci, perfecte, genial, ok, vale, molt be, thanks, adeu, adios',
 a:`De res! 🏀 Si tens cap altre dubte, aquí em tens.`}
];

const BOT_STOP=new Set('el la els les un una uns unes de del dels al als i o a en es que com per perque quin quina quins quines què me em et te se si no mes molt hi ha han he ho puc pot poden vull tinc tens meu meva meus meves mi mis los las con para por como del una y es mas muy hay mio mia pot ser fer fa qui quan on cal cap tot tots tota totes jo tu ell ella son soc'.split(' '));
function botNorm(s){ return String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/·/g,'').replace(/[^a-z0-9%+ ]+/g,' ').replace(/\s+/g,' ').trim(); }
function botWords(s){ return botNorm(s).split(' ').filter(w=>w&&(w.length>=2)&&!BOT_STOP.has(w)); }
function botSim(a,b){ // 0..1: igualtat o mateixa arrel
  if(a===b) return 1;
  const m=Math.min(a.length,b.length); if(m<4) return 0;
  let i=0; while(i<m&&a[i]===b[i]) i++;
  if(i>=Math.min(5,m)&&i>=m-3) return i===m?.85:.7;
  return 0;
}
let _botIdx=null;
function botIndex(){
  if(_botIdx) return _botIdx;
  _botIdx=BOT_KB.map((e,n)=>{
    const kp=String(e.k||'').split(',').map(s=>botNorm(s)).filter(Boolean);
    const kw=new Set(); kp.forEach(p=>botWords(p).forEach(w=>kw.add(w)));
    return {n,e,phrases:kp.filter(p=>p.includes(' ')||p.length>=3),kw:[...kw],qw:botWords(e.q),aw:[...new Set(botWords(String(e.a||'').replace(/<[^>]+>/g,' ')))]};
  });
  return _botIdx;
}
function botSearch(query){
  const qn=botNorm(query), qw=botWords(query);
  if(!qn) return [];
  const out=[];
  for(const it of botIndex()){
    let s=0, hit=0;
    for(const t of qw){
      let b=0;
      for(const w of it.kw){ const v=botSim(t,w)*3; if(v>b) b=v; }
      for(const w of it.qw){ const v=botSim(t,w)*2; if(v>b) b=v; }
      if(b<2){ for(const w of it.aw){ const v=botSim(t,w)*.5; if(v>b) b=v; } }
      if(b>0){ s+=b; if(b>=2) hit++; }
    }
    for(const p of it.phrases){ if(p.length>=4&&(' '+qn+' ').includes(' '+p+' ')) s+=p.includes(' ')?5:2.5; }
    if(qw.length>1&&hit===qw.length) s+=2; // tots els mots de la pregunta coincideixen
    if(qn===botNorm(it.e.q)) s+=20;
    if(s>0) out.push({n:it.n,e:it.e,s});
  }
  return out.sort((a,b)=>b.s-a.s);
}
/*BOT-ENGINE-END*/


/*BOT-UI-START*/
let _botBuilt=false, _botWelcomed=false;
const BOT_NOTFOUND=['No he trobat una resposta clara per a això. 🤔 Prova amb altres paraules (per exemple <i>mercat</i>, <i>capità</i>, <i>punts</i>, <i>QR</i>) o tria un tema:','Això no ho tinc clar. Reformula la pregunta amb altres paraules, o mira aquests temes:'];
function botScroll(){ const m=$('botMsgs'); if(m) setTimeout(()=>{ m.scrollTop=m.scrollHeight; },30); }
function botAdd(who,html,isText){
  const m=$('botMsgs'); if(!m) return null;
  const d=document.createElement('div'); d.className='bot-msg '+who;
  if(isText) d.textContent=html; else d.innerHTML=html;
  m.appendChild(d); botScroll(); return d;
}
function botQBtns(list){ return '<div class="bot-sugg">'+list.map(e=>`<button type="button" class="bot-q" data-q="${BOT_KB.indexOf(e)}">${e.q.replace(/</g,'&lt;')}</button>`).join('')+'</div>'; }
function botCatBtns(){ return '<div class="bot-sugg">'+BOT_CATS.map(c=>`<button type="button" class="bot-cat" data-cat="${c.id}">${c.i} ${c.t}</button>`).join('')+'</div>'; }
function botShowCat(id){
  const c=BOT_CATS.find(x=>x.id===id); if(!c) return;
  botAdd('user',c.i+' '+c.t,true);
  const list=BOT_KB.filter(e=>e.c===id&&!e.hide);
  setTimeout(()=>botAdd('bot',`<b>${c.i} ${c.t}</b>: tria una pregunta`+botQBtns(list)),150);
}
function botShowAnswer(e,related){
  let h=`<div class="bot-ans">${e.a}</div>`;
  if(e.d){ try{ h+=e.d(); }catch(x){} }
  if(e.go) h+=`<div class="bot-goRow"><button type="button" class="bot-go" data-go="${e.go}">Anar-hi →</button></div>`;
  if(related&&related.length) h+=`<div class="bot-rel">Potser també t'interessa:</div>`+botQBtns(related);
  botAdd('bot',h);
}
function botAsk(text){
  text=String(text||'').trim().slice(0,200); if(!text) return;
  botAdd('user',text,true);
  const res=botSearch(text).filter(r=>!r.e.hide||r.s>=8);
  const top=res[0];
  setTimeout(()=>{
    if(top&&top.s>=2.5){
      const rel=res.slice(1).filter(r=>!r.e.hide&&r.s>=Math.max(2.5,top.s*.45)).slice(0,2).map(r=>r.e);
      botShowAnswer(top.e,rel);
    } else {
      const near=res.filter(r=>!r.e.hide&&r.s>=1.2).slice(0,3).map(r=>r.e);
      let h=BOT_NOTFOUND[Math.floor(Math.random()*BOT_NOTFOUND.length)];
      if(near.length) h+='<div class="bot-rel">Potser volies dir…</div>'+botQBtns(near);
      h+=botCatBtns()+'<div class="bot-rel">Si encara no ho trobes, pregunta-ho a l\'organitzador del club.</div>';
      botAdd('bot',h);
    }
  },250);
}
function botWelcome(){
  if(_botWelcomed) return; _botWelcomed=true;
  const pop=['Quan tanca i quan obre el mercat?','Com es guanyen punts?','Què és el capità i com el trio?','Com sumo punts anant a veure partits?'].map(q=>BOT_KB.find(e=>e.q===q)).filter(Boolean);
  botAdd('bot',`Hola! 👋 Soc l'<b>assistent del Fantasy</b>. Escriu el teu dubte o tria un tema.`+botCatBtns()+'<div class="bot-rel">Preguntes habituals:</div>'+botQBtns(pop));
}
function botOpen(){
  initBot(); const m=$('botModal'); if(!m) return;
  m.style.display='flex'; document.body.classList.add('bot-open'); botWelcome(); botScroll();
  if(window.matchMedia&&window.matchMedia('(hover:hover)').matches) setTimeout(()=>{ const i=$('botInput'); if(i) i.focus(); },50);
}
function botClose(){ const m=$('botModal'); if(m) m.style.display='none'; document.body.classList.remove('bot-open'); }
function botHide(){ botClose(); const f=$('botFab'); if(f) f.style.display='none'; const m=$('botMsgs'); if(m) m.innerHTML=''; _botWelcomed=false; }
function initBot(){
  if(_botBuilt){ const f=$('botFab'); if(f) f.style.display=''; return; }
  _botBuilt=true;
  const fab=document.createElement('button'); fab.id='botFab'; fab.type='button'; fab.className='bot-fab'; fab.setAttribute('aria-label','Obrir l\'assistent d\'ajuda'); fab.innerHTML='<span>💬</span> Ajuda';
  document.body.appendChild(fab);
  // El botó es pot arrossegar i recorda on l'has deixat
  { let st=null, moved=false;
    const clamp=(x,y)=>({x:Math.min(Math.max(4,x),window.innerWidth-fab.offsetWidth-4),y:Math.min(Math.max(4,y),window.innerHeight-fab.offsetHeight-4)});
    const place=(x,y)=>{ const c=clamp(x,y); fab.style.left=c.x+'px'; fab.style.top=c.y+'px'; fab.style.right='auto'; fab.style.bottom='auto'; return c; };
    try{ const sv=JSON.parse(localStorage.getItem('botFabPos')||'null'); if(sv&&typeof sv.x==='number') place(sv.x,sv.y); }catch(e){}
    window.addEventListener('resize',()=>{ if(fab.style.left){ const r=fab.getBoundingClientRect(); place(r.left,r.top); } });
    fab.addEventListener('pointerdown',e=>{ const r=fab.getBoundingClientRect(); st={px:e.clientX,py:e.clientY,x:r.left,y:r.top,id:e.pointerId}; moved=false; try{ fab.setPointerCapture(e.pointerId); }catch(x){} });
    fab.addEventListener('pointermove',e=>{ if(!st) return; const dx=e.clientX-st.px, dy=e.clientY-st.py;
      if(!moved&&Math.hypot(dx,dy)>6){ moved=true; fab.classList.add('moving'); try{ fab.setPointerCapture(st.id); }catch(x){} }
      if(moved){ e.preventDefault(); place(st.x+dx,st.y+dy); } });
    const end=()=>{ if(!st) return; if(moved){ fab.classList.remove('moving'); const r=fab.getBoundingClientRect(); try{ localStorage.setItem('botFabPos',JSON.stringify({x:Math.round(r.left),y:Math.round(r.top)})); }catch(x){} window.__botMoved=Date.now(); } st=null; };
    fab.addEventListener('pointerup',end); fab.addEventListener('pointercancel',end);
    fab.addEventListener('click',()=>{ if(Date.now()-(window.__botMoved||0)<300) return; botOpen(); });
  }
  const modal=document.createElement('div'); modal.id='botModal'; modal.className='bot-modal'; modal.style.display='none';
  modal.innerHTML=`<div class="bot-box" role="dialog" aria-label="Assistent del Fantasy"><div class="bot-head"><b>🤖 Assistent del Fantasy</b><button type="button" id="botClose" aria-label="Tanca">✕</button></div><div id="botMsgs" class="bot-msgs" aria-live="polite"></div><div class="bot-topics" id="botTopics">${BOT_CATS.map(c=>`<button type="button" class="bot-cat" data-cat="${c.id}">${c.i} ${c.t}</button>`).join('')}</div><form id="botForm" class="bot-form" autocomplete="off"><input id="botInput" type="text" maxlength="200" placeholder="Escriu el teu dubte…" enterkeyhint="send"><button type="submit" aria-label="Envia">➤</button></form></div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click',ev=>{
    if(ev.target===modal){ botClose(); return; }
    const b=ev.target.closest('button'); if(!b) return;
    if(b.id==='botClose'){ botClose(); return; }
    if(b.dataset.q!==undefined){ const e=BOT_KB[+b.dataset.q]; if(e){ botAdd('user',e.q,true); setTimeout(()=>botShowAnswer(e,[]),200); } return; }
    if(b.dataset.cat){ botShowCat(b.dataset.cat); return; }
    if(b.dataset.go){ const g=b.dataset.go; botClose(); try{ showSection(g); }catch(x){} return; }
  });
  $('botForm').addEventListener('submit',ev=>{ ev.preventDefault(); const i=$('botInput'); const v=i.value; i.value=''; botAsk(v); });
  document.addEventListener('keydown',ev=>{ if(ev.key==='Escape') botClose(); });
}
/*BOT-UI-END*/

/* ===== LLIGUES PRIVADES ===== */
async function lgCall(fn,args){ const r=await rpc(fn,args||{}), t=await r.text(); if(!r.ok){ let m=t; try{ m=JSON.parse(t).message||t; }catch{} throw new Error(String(m).slice(0,200)); } return t?JSON.parse(t):null; }
function lgLink(code){ return `${location.origin}${location.pathname.replace(/index\.html$/,'')}#lliga=${code}`; }
async function lgShare(name,code){ const text=`Uneix-te a la meva lliga “${name}” al Fantasy del Club Bàsquet Alella! Codi: ${code}`; try{ if(navigator.share) await navigator.share({title:'Fantasy Bàsquet Alella',text,url:lgLink(code)}); else { await navigator.clipboard.writeText(text+' '+lgLink(code)); alert('Enllaç copiat!'); } }catch{} }
async function loadLeagues(){
  const box=$('leagueBox'); if(!box) return;
  try{ state.leagues=await lgCall('get_my_leagues'); }
  catch(e){ box.innerHTML=`<p class="st-empty">No s’han pogut carregar les lligues.<br><small>${escapeHtml(e.message)}</small></p>`; return; }
  renderLeagues();
}
function renderLeagues(){
  const box=$('leagueBox'); if(!box) return; const L=state.leagues||[];
  const list=L.length?L.map(l=>`<div class="lg-item${state.lgOpen===l.id?' open':''}" data-lg="${l.id}"><button type="button" class="lg-head" data-lgtoggle="${l.id}"><span class="lg-name">${escapeHtml(l.name)}${l.is_owner?' <small>👑</small>':''}</span><span class="lg-meta">👥 ${l.members} · ${l.my_pos?('#'+l.my_pos):'—'}</span></button><div class="lg-detail" id="lgDetail${l.id}"></div></div>`).join(''):`<p class="lg-empty">Encara no ets a cap lliga. Crea’n una per jugar amb la família o els amics, o escriu el codi que t’hagin passat.</p>`;
  box.innerHTML=`<p class="lg-intro">Una lliga privada és una classificació només per al teu grup. Els punts són els mateixos que a la classificació general. Màxim 5 lligues per persona i 30 participants per lliga.</p>${list}<div class="lg-forms"><div class="lg-row"><input id="lgName" maxlength="30" placeholder="Nom de la nova lliga"><button type="button" class="primary" id="lgCreate">Crear</button></div><div class="lg-row"><input id="lgCode" maxlength="10" placeholder="Codi d’una lliga" autocapitalize="characters" autocomplete="off"><button type="button" class="secondary" id="lgJoin">Unir-me</button></div></div>`;
  if(state.lgOpen) openLeague(state.lgOpen,true);
}
async function openLeague(id,keep){
  const det=$('lgDetail'+id); if(!det) return;
  if(!keep&&state.lgOpen===id){ state.lgOpen=null; document.querySelectorAll('.lg-item').forEach(x=>x.classList.remove('open')); det.innerHTML=''; return; }
  state.lgOpen=id;
  document.querySelectorAll('.lg-item').forEach(x=>x.classList.toggle('open',x.dataset.lg===String(id)));
  document.querySelectorAll('.lg-detail').forEach(x=>{ if(x!==det) x.innerHTML=''; });
  det.innerHTML='<p class="st-empty">Carregant…</p>';
  try{
    const d=await lgCall('get_league_ranking',{p_league:id}); await loadAvatars(); const  lg=d.league, rows=d.rows||[], fmt=v=>Number(v||0).toFixed(1).replace('.',',');
    det.innerHTML=`<div class="lg-code">Codi per convidar: <b>${escapeHtml(lg.code)}</b></div><div class="ranking-list">${rows.map(x=>`<div class="ranking-row${x.pos<=3?' top'+x.pos:''}${x.is_me?' mine':''}"><span class="ranking-pos">${['🥇','🥈','🥉'][x.pos-1]||x.pos}</span>${avHtml(x.fantasy_team_id,x.team_name,'av-sm')}<div class="ranking-name"><b>${escapeHtml(x.team_name)}</b>${x.is_me?'<span class="me-badge">TU</span>':''}${x.is_owner?'<small>👑 creador/a</small>':''}</div><strong>${fmt(x.total_points)} pts</strong>${lg.is_owner&&!x.is_me?`<button type="button" class="lg-x" data-lgrm="${x.fantasy_team_id}" data-lgid="${id}" aria-label="Treure de la lliga">✕</button>`:''}</div>`).join('')}</div><div class="lg-actions"><button type="button" class="primary" data-lgshare="${id}">📤 Convidar</button><button type="button" class="secondary" data-lgcopy="${id}">Copiar codi</button><button type="button" class="secondary" data-lgleave="${id}">Sortir</button>${lg.is_owner?`<button type="button" class="secondary danger" data-lgdel="${id}">Esborrar lliga</button>`:''}</div>`;
  }catch(e){ det.innerHTML=`<p class="st-empty">No s’ha pogut carregar.<br><small>${escapeHtml(e.message)}</small></p>`; }
}
document.addEventListener('click',async e=>{
  const box=$('leagueBox'); const t=e.target.closest('[data-lgtoggle],[data-lgshare],[data-lgcopy],[data-lgleave],[data-lgdel],[data-lgrm],#lgCreate,#lgJoin');
  if(!t||!box||!box.contains(t)) return;
  const find=id=>(state.leagues||[]).find(l=>String(l.id)===String(id));
  try{
    if(t.dataset.lgtoggle){ openLeague(Number(t.dataset.lgtoggle)); }
    else if(t.dataset.lgshare){ const l=find(t.dataset.lgshare); if(l) lgShare(l.name,l.code); }
    else if(t.dataset.lgcopy){ const l=find(t.dataset.lgcopy); if(l){ try{ await navigator.clipboard.writeText(l.code); alert('Codi copiat: '+l.code); }catch{ prompt('Codi de la lliga:',l.code); } } }
    else if(t.dataset.lgleave){ const l=find(t.dataset.lgleave); if(l&&confirm(`Vols sortir de la lliga “${l.name}”?`)){ await lgCall('leave_league',{p_league:l.id}); state.lgOpen=null; await loadLeagues(); } }
    else if(t.dataset.lgdel){ const l=find(t.dataset.lgdel); if(l&&confirm(`Esborrar la lliga “${l.name}” per a tothom? No es pot desfer.`)){ await lgCall('delete_league',{p_league:l.id}); state.lgOpen=null; await loadLeagues(); } }
    else if(t.dataset.lgrm){ if(confirm('Vols treure aquesta persona de la lliga?')){ await lgCall('remove_league_member',{p_league:Number(t.dataset.lgid),p_fantasy_team:Number(t.dataset.lgrm)}); await loadLeagues(); } }
    else if(t.id==='lgCreate'){ const n=($('lgName').value||'').trim(); if(n.length<3) return alert('Escriu un nom d’entre 3 i 30 lletres.'); t.disabled=true; try{ const d=await lgCall('create_league',{p_name:n}); state.lgOpen=d.id; await loadLeagues(); confetti(); alert(`🎉 Lliga creada! El codi és ${d.code}. Toca “Convidar” per compartir-lo.`); } finally{ t.disabled=false; } }
    else if(t.id==='lgJoin'){ const c=($('lgCode').value||'').trim(); if(!c) return alert('Escriu el codi de la lliga.'); t.disabled=true; try{ const d=await lgCall('join_league',{p_code:c}); state.lgOpen=d.id; await loadLeagues(); alert(`👥 T’has unit a la lliga “${d.name}”!`); } finally{ t.disabled=false; } }
  }catch(err){ alert('⚠️ '+(err.message||err)); }
});
(function(){ const m=location.hash.match(/lliga=([A-Za-z0-9]{4,10})/); if(m){ try{ localStorage.setItem('lgCode',m[1].toUpperCase()); }catch{} history.replaceState(null,'',location.pathname+location.search); } })();
async function redeemLeague(){
  let c=null; try{ c=localStorage.getItem('lgCode'); }catch{} if(!c) return;
  try{ localStorage.removeItem('lgCode'); }catch{}
  try{ const d=await lgCall('join_league',{p_code:c}); state.lgOpen=d.id; showSection('ranking'); const tb=document.querySelector('.rk-tab[data-rk="leagues"]'); if(tb) tb.click(); confetti(); alert(`👥 T’has unit a la lliga “${d.name}”!`); }
  catch(err){ alert('⚠️ No m’he pogut unir a la lliga: '+(err.message||err)); }
}

/* ===== RESUM DE LA JORNADA ===== */
async function loadSummary(roundId){
  const card=$('sumCard'), box=$('sumBox'); if(!card||!box) return;
  try{
    const d=await lgCall('get_round_summary',roundId?{p_round:roundId}:{});
    state.summary=d; renderSummary();
  }catch(e){ card.style.display='none'; }
}
function renderSummary(){
  const card=$('sumCard'), box=$('sumBox'), d=state.summary; if(!card||!box) return;
  if(!d||!d.available){ card.style.display='none'; return; }
  card.style.display='';
  const fmt=v=>Number(v||0).toFixed(1).replace('.',','), medal=['🥇','🥈','🥉'];
  const sel=(d.rounds||[]).length>1?`<select id="sumSel" class="sum-sel" aria-label="Tria la jornada">${d.rounds.map(r=>`<option value="${r.id}"${r.id===d.round_id?' selected':''}>Jornada ${r.round_number}</option>`).join('')}</select>`:`<span class="sum-pill">Jornada ${d.round_number}</span>`;
  let h=`<div class="sum-head">${sel}${d.results&&d.results.total?`<span class="sum-club">🏀 Victòries ${d.results.wins} · Derrotes ${d.results.losses}</span>`:''}</div>`;
  if(d.me) h+=`<div class="sum-me">El teu equip: posició <b>${d.me.position}</b> amb <b>${fmt(d.me.pts)} pts</b> aquesta jornada</div>`;
  if((d.top_teams||[]).length) h+=`<div class="sum-sec">🏆 Equips de la jornada</div>`+d.top_teams.map(t=>`<div class="sum-row${t.is_me?' mine':''}"><span>${medal[t.pos-1]||t.pos}</span><b>${escapeHtml(t.name)}${t.is_me?' <small>(tu)</small>':''}</b><em>${fmt(t.pts)} pts</em></div>`).join('');
  if(d.player) h+=`<div class="sum-sec">⭐ Jugador de la jornada</div><div class="sum-row"><span>🏀</span><b>${escapeHtml(d.player.name)}<small>${escapeHtml(d.player.team||'')}</small></b><em>${fmt(d.player.pts)} pts</em></div>`;
  if(d.gem) h+=`<div class="sum-sec">💎 La joia de la jornada</div><div class="sum-row"><span>💎</span><b>${escapeHtml(d.gem.name)}<small>${escapeHtml(d.gem.team||'')} · valia ${fmt(d.gem.value)} M€</small></b><em>${fmt(d.gem.pts)} pts</em></div>`;
  const pr=d.predictions||{}; if(pr.best||pr.perfect) h+=`<div class="sum-sec">🔮 Pronòstics</div>`+(pr.best?`<div class="sum-line">Equip més ben pronosticat: <b>${escapeHtml(pr.best.team)}</b> (${pr.best.pct}% d’encerts)</div>`:'')+(pr.perfect?`<div class="sum-line">Plenaris aquesta jornada: <b>${pr.perfect}</b> 🎰</div>`:'');
  box.innerHTML=h;
  const s=$('sumSel'); if(s) s.onchange=()=>loadSummary(Number(s.value));
}
/* ===== INSÍGNIES ===== */
async function loadBadges(){
  const card=$('badgeCard'), box=$('badgeBox'); if(!card||!box) return;
  try{
    const d=await lgCall('get_my_badges');
    if(!d||!d.total){ card.style.display='none'; return; }
    state.badges=d; renderBadges();
    const nw=(d.new||[]); if(nw.length){
      let seen={}; try{ seen=JSON.parse(localStorage.getItem('badgesSeen')||'{}'); }catch{}
      const fresh=nw.filter(c=>!seen[c]);
      if(fresh.length){ fresh.forEach(c=>seen[c]=1); try{ localStorage.setItem('badgesSeen',JSON.stringify(seen)); }catch{}
        const names=fresh.map(c=>{ const b=d.badges.find(x=>x.code===c); return b?`${b.icon} ${b.title}`:c; });
        confetti(); setTimeout(()=>alert('🏅 Nova insígnia'+(names.length>1?'s':'')+'!\n'+names.join('\n')),400); }
    }
  }catch(e){ card.style.display='none'; }
}
function renderBadges(){
  const card=$('badgeCard'), box=$('badgeBox'), d=state.badges; if(!card||!box||!d) return;
  card.style.display='';
  $('badgeSub').textContent=`${d.earned} de ${d.total} aconseguides`;
  box.innerHTML=`<div class="bd-grid">${d.badges.map(b=>`<button type="button" class="bd${b.earned?' on':''}" data-bd="${b.code}"><span class="bd-i">${b.earned?b.icon:'🔒'}</span><span class="bd-t">${escapeHtml(b.title)}</span></button>`).join('')}</div><div id="bdInfo" class="bd-info">Toca una insígnia per veure com aconseguir-la.</div>`;
}
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-bd]'); const box=$('badgeBox'); if(!t||!box||!box.contains(t)) return;
  const b=(state.badges&&state.badges.badges||[]).find(x=>x.code===t.dataset.bd); if(!b) return;
  box.querySelectorAll('.bd').forEach(x=>x.classList.toggle('sel',x===t));
  const prog=b.earned?'✅ Aconseguida':(b.goal>1?`Progrés: ${Math.max(0,b.progress)}/${b.goal}`:'Encara no aconseguida');
  $('bdInfo').innerHTML=`<b>${b.icon} ${escapeHtml(b.title)}</b><br>${escapeHtml(b.desc)}<br><small>${prog}</small>`;
});
setInterval(()=>{ if(document.visibilityState==='visible'){ loadBadges(); } },600000);

const APP_VERSION=118; { const el=$('verJs'); if(el) el.textContent='v'+APP_VERSION; }

/* ===== ANIMACIONS ===== */
const reduceMotion=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
function playCourt(){ const c=$('teamPlayers'); if(!c) return; c.classList.add('done'); c.classList.remove('play'); void c.offsetWidth; c.classList.add('play'); setTimeout(()=>c.classList.remove('play'),1700); }
(function(){
  const c=$('teamPlayers'); if(!c) return;
  if(!('IntersectionObserver' in window)){ c.classList.add('done'); return; }
  new IntersectionObserver(es=>es.forEach(e=>{ if(e.isIntersecting) playCourt(); }),{threshold:.35}).observe(c);
})();
function animateMoney(el,to){
  if(!el) return; const from=el.dataset.v===undefined?to:Number(el.dataset.v); el.dataset.v=to;
  if(from===to||reduceMotion()){ el.textContent=money(to); return; }
  el.classList.remove('flash-up','flash-down'); void el.offsetWidth; el.classList.add(to>from?'flash-up':'flash-down');
  const t0=performance.now();
  (function step(t){ const k=Math.min(1,(t-t0)/700), e=1-Math.pow(1-k,3); el.textContent=money(from+(to-from)*e); if(k<1) requestAnimationFrame(step); })(t0);
}
function confetti(){
  if(reduceMotion()) return;
  const box=document.createElement('div'); box.className='confetti'; const cols=['#e8762c','#0f6b46','#ffffff','#f5c542'];
  for(let i=0;i<70;i++){ const s=document.createElement('i'); s.style.cssText=`left:${Math.random()*100}%;background:${cols[i%4]};animation-delay:${Math.random()*.6}s;animation-duration:${2+Math.random()*1.5}s;transform:rotate(${Math.random()*360}deg)`; box.appendChild(s); }
  document.body.appendChild(box); setTimeout(()=>box.remove(),4300);
}

init();

/*HIST-START*/
/* ===== HISTORIAL DE LA PLANTILLA ===== */
let _histAt=0, _histPending=null;
async function loadHistory(force){
  const box=$('histBox'); if(!box) return;
  if(_histPending) return _histPending;
  if(!force&&state.hist&&Date.now()-_histAt<8000) return;
  const owner=state.teamId;
  _histAt=Date.now();
  _histPending=(async()=>{ try{
    const r=await rpc('get_squad_history',{}), t=await r.text(); if(!r.ok) throw new Error(t.slice(0,140));
    if(owner!==state.teamId) return;
    state.hist=(JSON.parse(t).rounds)||[];
    if(state.histSel==null||state.histSel>state.hist.length) state.histSel=state.hist.length?state.hist.length-1:0;
    renderHistory();
  }catch(e){ if(owner===state.teamId) box.innerHTML=`<p class="st-empty">No s’ha pogut carregar l’historial.<br><small>${escapeHtml(e.message||'')}</small></p>`; } })();
  try{ await _histPending; }finally{ _histPending=null; }
}
function hsRes(r){ return r==='win'?'Victòria':(r==='loss'?'Derrota':'Sense partit'); }
function hsPts(v){ if(v===null||v===undefined) return '—'; v=Number(v); return (v>0?'+':'')+f1(v); }
function hsPhotoP(p){ return p.photo?`<img src="${escapeHtml(p.photo)}" alt="" data-ph="👤" onerror="fixImageError(this)">`:'<img src="logo.png" alt="" class="logo-ph">'; }
function hsPhotoC(c){ const u=(c.photo&&String(c.photo).includes('/storage/v1/'))?c.photo:`entrenador-${c.id}.jpeg`; return `<img src="${escapeHtml(u)}" alt="" data-ph="🧑‍🏫" onerror="fixImageError(this)">`; }
function hsCurrent(){
  const pl=(state.rosterPlayers||[]).map(x=>{ const p=(state.players||[]).find(q=>String(q.id)===String(x.player_id)); return p?{id:p.id,name:p.name,surname:p.surname,photo:p.photo_url,real_team_id:p.real_team_id,pts:null,result:null,captain:String(state.captainId||'')===String(p.id)}:null; }).filter(Boolean);
  const co=(state.rosterCoaches||[]).map(x=>{ const c=(state.coaches||[]).find(q=>String(q.id)===String(x.coach_id)); return c?{id:c.id,name:c.name,surname:c.surname,photo:c.photo_url,real_team_id:x.real_team_id,pts:null,result:null}:null; }).filter(Boolean);
  return {players:pl,coaches:co};
}
function isoWeek(day){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day||'')) return null;
  const d=new Date(day+'T00:00:00Z'); if(!Number.isFinite(+d)) return null;
  d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
  const year=d.getUTCFullYear(), jan=new Date(Date.UTC(year,0,1));
  return `${year}-${String(Math.ceil(((d-jan)/864e5+1)/7)).padStart(2,'0')}`;
}
async function historyRows(path){
  const rows=[];
  for(let offset=0;;offset+=500){
    const r=await api(`${path}&limit=500&offset=${offset}`); if(!r.ok) throw new Error();
    const part=await r.json(); rows.push(...part);
    if(part.length<500) return rows;
  }
}
async function loadRoundExtras(force=false){
  const owner=state.session?.user?.id;
  if(!owner||(!force&&state.roundExtras)||state.roundExtrasLoad===owner) return;
  state.roundExtrasLoad=owner;
  const filter=`user_id=eq.${encodeURIComponent(owner)}`;
  const [bonus,att]=await Promise.allSettled([
    historyRows(`bonus_points?${filter}&select=id,kind,ref,points&order=id`),
    historyRows(`match_attendance?${filter}&select=match_id,points,club_matches(match_date)&order=match_id`)
  ]);
  if(owner!==state.session?.user?.id) return;
  state.roundExtrasLoad=null;
  const x={prediction:new Map(),week:new Map(),unknownQR:0,other:0,bonus:bonus.status==='fulfilled',attendance:att.status==='fulfilled'};
  const week=id=>{ if(!x.week.has(id)) x.week.set(id,{qr:0,missions:0}); return x.week.get(id); };
  if(x.bonus) for(const row of bonus.value){
    const ref=String(row.ref||''), pts=Number(row.points||0);
    if(row.kind==='predict'||row.kind==='predict_full'){
      const id=ref.split(':')[0]; if(/^\d+$/.test(id)) x.prediction.set(id,(x.prediction.get(id)||0)+pts); else x.other+=pts;
    }else if(/^mission_/.test(row.kind)&&/^\d{4}-\d{2}$/.test(ref)) week(ref).missions+=pts;
    else x.other+=pts;
  }
  if(x.attendance) for(const row of att.value){
    const id=isoWeek(row.club_matches?.match_date), pts=Number(row.points||0);
    if(id) week(id).qr+=pts; else x.unknownQR+=pts;
  }
  state.roundExtras=x;
  const hadFocus=$('roundBreakdown')?.contains(document.activeElement); renderHistory();
  if(hadFocus) $('roundBreakdown')?.querySelector('summary')?.focus({preventScroll:true});
}
function pointsWeekHtml(){
  const x=state.roundExtras;
  if(!x) return '<p>Carregant els extres…</p>';
  const ids=[...x.week.keys()].sort().reverse();
  const active=ids.includes(state.histWeek)?state.histWeek:ids[0];
  const row=x.week.get(active);
  const weekName=id=>`Setmana ${Number(id.slice(5))} de ${id.slice(0,4)}`;
  if(!ids.length&&x.bonus&&x.attendance&&!x.unknownQR&&!x.other) return '<p>Encara no tens punts de QR ni de missions.</p>';
  const value=(known,val)=>known?`${hsPts(val)} pts`:'No disponible';
  return (row?`<label for="histWeek">Setmana del calendari</label><select id="histWeek">${ids.map(w=>`<option value="${w}"${w===active?' selected':''}>${weekName(w)}</option>`).join('')}</select><dl class="points-grid"><div><dt>Assistència amb QR</dt><dd>${value(x.attendance,row.qr)}</dd></div><div><dt>Missions</dt><dd>${value(x.bonus,row.missions)}</dd></div></dl>`:'')+
    (x.unknownQR?`<p>Assistència sense data de partit: <b>${hsPts(x.unknownQR)} pts</b>.</p>`:'')+
    (x.other?`<p>Altres extres sense jornada assignada (com invitacions o ratxes): <b>${hsPts(x.other)} pts</b>.</p>`:'')+
    (!x.bonus||!x.attendance?'<p>No s’han pogut carregar tots els extres. <button type="button" class="secondary" id="reloadRoundExtras">Torna-ho a provar</button></p>':'');
}
function roundBreakdown(cur){
  if(!cur) return '';
  const by=rows=>rows.reduce((a,r)=>a+Number(r.pts||0),0);
  const players=by(cur.players), coaches=by(cur.coaches), captain=cur.players.some(p=>p.captain&&p.result==='win')?10:0;
  const valid=Math.abs(Number(cur.pts)-players-coaches-captain)<0.005;
  const x=state.roundExtras, pred=x?.bonus?(x.prediction.get(String(cur.round_id))||0):null;
  const line=(name,v)=>`<div><dt>${name}</dt><dd>${v==null?'—':hsPts(v)+' pts'}</dd></div>`;
  return `<details id="roundBreakdown" class="round-breakdown"${state.histDetails?' open':''}>
    <summary>Com s’han sumat els punts de la Jornada ${cur.round_number}?</summary>
    <dl class="points-grid">${line('Jugadors',valid?players:null)}${line('Entrenadors',valid?coaches:null)}${line('Extra de capità',valid?captain:null)}${line('Pronòstics',pred)}${line('Total de la jornada (pista i pronòstics)',pred==null?null:Number(cur.pts)+pred)}</dl>
    ${valid?'':`<p>El detall de la pista no coincideix amb el total oficial (${hsPts(cur.pts)} pts). Es manté el total oficial.</p>`}
    <h5>QR i missions per setmana</h5><p>Aquests punts compten a la classificació, però es guarden per setmana del calendari i no s’assignen automàticament a cap jornada Fantasy.</p><div id="histWeekData">${pointsWeekHtml()}</div>
  </details>`;
}
function renderHistory(){
  const box=$('histBox'), sub=$('histSub'); if(!box) return;
  const H=state.hist||[];
  if(!H.length){ if(sub) sub.textContent=''; box.innerHTML='<p class="st-empty">Encara no hi ha jornades processades. Quan es processi la primera jornada, aquí veuràs l’evolució de la teva plantilla i qui hi havia a cada jornada.</p>'; return; }
  const last=H[H.length-1], best=H.reduce((a,r)=>Number(r.pts)>Number(a.pts)?r:a,H[0]);
  const lab=H.map(r=>'J'+r.round_number);
  if(sub) sub.textContent=`${H.length} ${H.length===1?'jornada processada':'jornades processades'}`;
  const tile=(k,v,c='')=>`<div><small>${k}</small><b class="${c}">${v}</b></div>`;
  const kp=`<div class="st-kpis">${tile('Punts acumulats',f1(last.total))}${tile('Posició',last.pos+'/'+last.teams)}${tile('Millor jornada',`${hsPts(best.pts)} <small>(J${best.round_number})</small>`)}</div>`;
  const ch=`<h4>Punts acumulats</h4>${svgLine(H.map(r=>Number(r.total)),lab)}<h4>Punts per jornada</h4>${svgBars(H.slice(-12).map(r=>({total_points:r.pts,win_points:r.pts,highlight_points:0})),lab.slice(-12))}<h4>Posició a la classificació <small>(més amunt = millor)</small></h4>${svgLine(H.map(r=>Number(r.pos)),lab,v=>v+'º',true)}`;
  const sel=Math.min(state.histSel==null?H.length-1:state.histSel,H.length);
  const chips=H.map((r,i)=>`<button type="button" class="hs-chip${sel===i?' on':''}" data-hs="${i}">J${r.round_number}</button>`).join('')+`<button type="button" class="hs-chip now${sel===H.length?' on':''}" data-hs="${H.length}">Ara</button>`;
  const isNow=sel===H.length, cur=isNow?hsCurrent():H[sel], prev=isNow?H[H.length-1]:(sel>0?H[sel-1]:null);
  const pk=x=>String(x.id), ck=x=>x.id+':'+x.real_team_id;
  const prevP=new Set((prev?prev.players:[]).map(pk)), prevC=new Set((prev?prev.coaches:[]).map(ck));
  const curP=new Set(cur.players.map(pk)), curC=new Set(cur.coaches.map(ck));
  const rowP=p=>{ const isNew=prev&&!prevP.has(pk(p)); const cap=p.captain?`<span class="hs-c">C${p.result==='win'?' +10':''}</span>`:''; const cl=p.pts===null||p.pts===undefined?'':(Number(p.pts)>0?'pos':(Number(p.pts)<0?'neg':'')); return `<div class="hs-row" data-kind="player" data-id="${p.id}" data-tid="${p.real_team_id}">${hsPhotoP(p)}<div class="hs-nm"><b>${escapeHtml((p.name||'')+' '+(p.surname||''))} ${cap}${isNew?'<span class="hs-new">🆕 Fitxat</span>':''}</b><small>${escapeHtml(teamName(p.real_team_id))}</small></div><div class="hs-pts ${cl}">${isNow?'':hsPts(p.pts)}<small>${isNow?'':hsRes(p.result)}</small></div></div>`; };
  const rowC=c=>{ const isNew=prev&&!prevC.has(ck(c)); const cl=c.pts===null||c.pts===undefined?'':(Number(c.pts)>0?'pos':''); return `<div class="hs-row" data-kind="coach" data-id="${c.id}" data-tid="${c.real_team_id}">${hsPhotoC(c)}<div class="hs-nm"><b>${escapeHtml((c.name||'')+' '+(c.surname||''))} <span class="hs-tag">Entrenador</span>${isNew?'<span class="hs-new">🆕 Fitxat</span>':''}</b><small>${escapeHtml(teamName(c.real_team_id))}</small></div><div class="hs-pts ${cl}">${isNow?'':hsPts(c.pts)}<small>${isNow?'':hsRes(c.result)}</small></div></div>`; };
  const outP=prev?prev.players.filter(p=>!curP.has(pk(p))):[], outC=prev?prev.coaches.filter(c=>!curC.has(ck(c))):[];
  const outs=[...outP.map(p=>`${p.name} ${p.surname||''}`.trim()),...outC.map(c=>`${c.name} ${c.surname||''}`.trim()+' (entrenador)')];
  let head;
  if(isNow) head=`<div class="hs-head"><b>Plantilla actual</b><span>${cur.players.length}/8 jugadors · ${cur.coaches.length}/2 entrenadors</span></div>`;
  else { const dp=prev?Number(prev.pos)-Number(cur.pos):0; head=`<div class="hs-head"><b>Jornada ${cur.round_number}</b><span class="hs-pill ${Number(cur.pts)>0?'pos':(Number(cur.pts)<0?'neg':'')}">${hsPts(cur.pts)} pts</span><span>Acumulat ${f1(cur.total)}</span><span>Posició ${cur.pos}/${cur.teams}${dp>0?` <i class="hs-up">▲${dp}</i>`:(dp<0?` <i class="hs-down">▼${-dp}</i>`:'')}</span></div>`; }
  const det=head+roundBreakdown(isNow?null:cur)+`<div class="hs-sec">Jugadors</div>${cur.players.length?cur.players.map(rowP).join(''):'<p class="st-empty">Cap jugador.</p>'}<div class="hs-sec">Entrenadors</div>${cur.coaches.length?cur.coaches.map(rowC).join(''):'<p class="st-empty">Cap entrenador.</p>'}`+(outs.length?`<div class="hs-out"><b>🚪 Ja no hi eren${isNow?' (respecte a l’última jornada)':' (respecte a la jornada anterior)'}:</b> ${escapeHtml(outs.join(', '))}</div>`:'');
  box.innerHTML=kp+ch+`<h4>Plantilla jornada a jornada</h4><div class="hs-chips">${chips}</div><div id="histDet">${det}</div><small class="hs-note">Les gràfiques mostren només els punts de pista. Obre el desglossament d’una jornada per veure també els pronòstics i consulta el QR i les missions per setmana.</small>`;
}
$('rankBreakdown').onclick=async()=>{
  showSection('team'); await loadHistory();
  if(state.hist?.length){ state.histSel=state.hist.length-1; state.histDetails=true; renderHistory(); loadRoundExtras(); }
  $('histCard').scrollIntoView({block:'start'}); $('roundBreakdown')?.querySelector('summary')?.focus({preventScroll:true});
};
$('histCard').addEventListener('toggle',e=>{
  if(e.target.id!=='roundBreakdown'||!e.target.isConnected) return;
  state.histDetails=e.target.open;
  if(e.target.open) loadRoundExtras();
},true);
$('histCard').addEventListener('change',e=>{
  if(e.target.id!=='histWeek') return;
  state.histWeek=e.target.value;
  const data=$('histWeekData'); data.innerHTML=pointsWeekHtml(); $('histWeek')?.focus({preventScroll:true});
});
$('histCard').addEventListener('click',e=>{
  const chip=e.target.closest('[data-hs]'); if(chip){ state.histSel=Number(chip.dataset.hs); renderHistory(); document.querySelector(`[data-hs="${state.histSel}"]`)?.focus({preventScroll:true}); return; }
  if(e.target.closest('#reloadRoundExtras')){ loadRoundExtras(true); return; }
  const row=e.target.closest('.hs-row'); if(row) openStats(Number(row.dataset.id),row.dataset.kind==='coach'?'coach':'player',row.dataset.tid?Number(row.dataset.tid):null);
});
/*HIST-END*/

/*MG-START*/
/* Minijocs: Llançaments lliures (només diversió: rècord i rànquing, sense punts del Fantasy) */
var MGX={ord:{title:'📊 Ordena’ls',name:'Ordena’ls',dur:60,unit:'rondes perfectes',intro:'Veuràs 4 jugadors: toca’ls del que té MÉS valor de mercat al que en té MENYS. 1 minut: +3 per cada toc correcte i +10 per ronda perfecta. Les ratxes sumen extra!'},eq:{title:'🏟️ De quin equip?',name:'De quin equip?',dur:30,unit:'encerts',intro:'Veuràs la foto d’un jugador: endevina a quin equip del club juga. 30 segons: 10 punts per encert i les ratxes sumen extra!'},vf:{title:'✅ Vertader o fals',name:'Vertader o fals',dur:30,unit:'encerts',intro:'Et direm una frase sobre un jugador (equip, dorsal o valor): és vertadera o falsa? 30 segons: 10 punts per encert i les ratxes sumen extra!'},tap:{title:'🏀 Pilota ràpida',name:'Pilota ràpida',dur:30,unit:'pilotes agafades',intro:'Toca les pilotes 🏀 abans que desapareguin. Compte amb les targetes vermelles 🟥: et resten punts! 30 segons, i cada cop va més ràpid.'}};
var MG={raf:0,run:null,tab:'play',best:null,game:'fts',bests:{}};
function mgEnsureDom(){
  if($('mgModal')) return;
  const m=document.createElement('div'); m.id='mgModal'; m.className='mg-modal'; m.style.display='none';
  m.innerHTML=`<div class="mg-box"><div class="mg-top"><b id="mgTopTitle">🏀 Llançaments lliures</b><span class="mg-tabs"><button data-mgt="play" class="on">Jugar</button><button data-mgt="rank">Rànquing</button></span><button id="mgClose" aria-label="Tanca">✕</button></div>
  <div id="mgPlay"><div class="mg-hud"><span>⏱ <b id="mgTime">30</b></span><span>🏀 <b id="mgScore">0</b></span><span>🔥 <b id="mgStreak">0</b></span><span>🏆 <b id="mgBest">–</b></span></div>
  <div class="mg-stage"><canvas id="mgCanvas" width="360" height="520"></canvas><div class="mg-who" id="mgWhoBox" style="display:none"></div><div class="mg-over" id="mgOver"><div><h3 id="mgTitle">Preparat?</h3><p id="mgMsg">Llisca el dit cap amunt per llançar. 30 segons: encerta tantes cistelles com puguis! Cada cistella val 2 punts i les ratxes sumen extra.</p><button class="primary" id="mgGo">Jugar</button></div></div></div></div>
  <div id="mgRank" style="display:none"><p class="st-empty">Carregant…</p></div></div>`;
  document.body.appendChild(m);
  $('mgClose').onclick=mgClose; $('mgGo').onclick=mgStart; $('mgWhoBox').addEventListener('click',e=>{ const b=e.target.closest('[data-wo]'); if(b) return whoPick(b); const xo=e.target.closest('[data-oo]'); if(xo) return ordPick(xo); const xe=e.target.closest('[data-eo]'); if(xe) return eqPick(xe); const xv=e.target.closest('[data-vo]'); if(xv) return vfPick(xv); const xt=e.target.closest('[data-to]'); if(xt) return tapPick(xt); const h=e.target.closest('[data-ho]'); if(h) return hlPick(h); const mc=e.target.closest('[data-mi]'); if(mc) memPick(mc); });
  m.addEventListener('click',e=>{ if(e.target===m) mgClose(); const t=e.target.closest('[data-mgt]'); if(t) mgTab(t.dataset.mgt); });
  document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&m.style.display!=='none') mgClose(); });
  mgBind();
}
function mgOpen(game){
  game=(game==='who'||game==='hl'||game==='mem'||MGX[game])?game:'fts'; mgEnsureDom(); whoStop(); cancelAnimationFrame(MG.raf); MG.run=null; MG.game=game;
  $('mgModal').style.display='flex'; document.body.style.overflow='hidden';
  $('mgTopTitle').textContent=MGX[game]?MGX[game].title:game==='who'?'🧑 Qui és?':game==='hl'?'⚖️ Més o menys':game==='mem'?'🃏 Memòria de cares':'🏀 Llançaments lliures';
  $('mgCanvas').style.visibility=game==='fts'?'':'hidden'; $('mgWhoBox').style.display=game==='fts'?'none':'flex'; $('mgWhoBox').innerHTML='';
  $('mgTime').textContent=MGX[game]?MGX[game].dur:(game==='hl'||game==='mem')?60:30; $('mgScore').textContent=0; $('mgStreak').textContent=0; $('mgBest').textContent=MG.bests[game]??'–';
  mgTab('play');
  if(MGX[game]) mgShowOver(MGX[game].name,MGX[game].intro,'Jugar');
  else if(game==='who') mgShowOver('Qui és?','Només veuràs un tros de la foto: endevina el nom de cada jugador o entrenador del club. 30 segons: 10 punts per encert i les ratxes sumen extra!','Jugar');
  else if(game==='mem') mgShowOver('Memòria de cares','Gira les cartes i troba les parelles de fotos iguals. 1 minut: 10 punts per parella, +20 si acabes el taulell, i les ratxes sumen extra!','Jugar');
  else if(game==='hl') mgShowOver('Més o menys','Veuràs dos jugadors: toca el que té MÉS punts al Fantasy o MÉS valor de mercat. 1 minut: 10 punts per encert i les ratxes sumen extra!','Jugar');
  else { mgShowOver('Preparat?','Llisca el dit cap amunt per llançar. 30 segons: encerta tantes cistelles com puguis! Cada cistella val 2 punts i les ratxes sumen extra.','Jugar'); mgDraw(null); }
}
function mgClose(){ cancelAnimationFrame(MG.raf); whoStop(); MG.run=null; const m=$('mgModal'); if(m) m.style.display='none'; document.body.style.overflow=''; }
function mgTab(t){
  MG.tab=t; document.querySelectorAll('[data-mgt]').forEach(b=>b.classList.toggle('on',b.dataset.mgt===t));
  $('mgPlay').style.display=t==='play'?'':'none'; $('mgRank').style.display=t==='rank'?'':'none';
  if(t==='rank'){ if(MG.run){ whoStop(); MG.run=null; cancelAnimationFrame(MG.raf); mgShowOver('Pausa','Has sortit de la partida.','Jugar'); } mgLoadRank(); }
}
async function mgLoadRank(){
  const box=$('mgRank'); box.innerHTML='<p class="st-empty">Carregant…</p>';
  try{
    const d=await lgCall('get_minigame_ranking',{p_game:MG.game}); const top=(d&&d.top)||[];
    if(!top.length){ box.innerHTML='<p class="st-empty">Ningú ha jugat encara. Sigues el primer! 🏆</p>'; return; }
    box.innerHTML='<ol class="mg-rank">'+top.map(r=>`<li class="${r.me?'me':''}"><span class="p">${r.pos<=3?['🥇','🥈','🥉'][r.pos-1]:r.pos}</span><span class="n">${escapeHtml(r.name)}${r.me?' (tu)':''}</span><span class="s">${r.best} pts</span></li>`).join('')+'</ol><p class="st-empty">Només diversió: aquest rànquing no suma punts al Fantasy.</p>';
  }catch(e){ box.innerHTML=`<p class="st-empty">No s’ha pogut carregar el rànquing.<br><small>${escapeHtml(e.message)}</small></p>`; }
}
function mgShowOver(title,msg,btn){ $('mgTitle').textContent=title; $('mgMsg').textContent=msg; $('mgGo').textContent=btn||'Jugar'; $('mgOver').style.display='flex'; }
/* ===== Joc 3D (perspectiva + física 3D pròpies, sense llibreries) ===== */
var MG3={cx:0,cy:2.9,cz:7.7,pitch:.2,F:470,oy:225,R:.5,br:.12,G:9.8,sz:4.6,sy:1.15,rimY:3.05};
function mgP(x,y,z){ const c=Math.cos(MG3.pitch),s=Math.sin(MG3.pitch), dx=x-MG3.cx, dy=y-MG3.cy, dz=z-MG3.cz;
  const dep=-dy*s-dz*c, up=dy*c-dz*s, k=MG3.F/dep; return {x:180+dx*k, y:MG3.oy-up*k, k}; }
function mgHoop(g){ const sc=g.score, hc=g.hc;
  const amp=sc>=6?Math.min(1.5,.35+sc*.035):0, sp=1.1+Math.min(1.4,sc/22);
  return {x:amp?Math.sin(hc*sp)*amp:0, z:sc>=14?Math.sin(hc*.65)*.7:0}; }
function mgStart(){
  if(MG.game==='who') return whoStart();
  if(MG.game==='hl') return hlStart();
  if(MG.game==='mem') return memStart();
  if(MG.game==='ord') return ordStart();
  if(MG.game==='eq') return eqStart();
  if(MG.game==='vf') return vfStart();
  if(MG.game==='tap') return tapStart();
  mgEnsureDom(); cancelAnimationFrame(MG.raf);
  $('mgOver').style.display='none';
  MG.run={t0:performance.now(),score:0,streak:0,ball:null,msg:'',msgT:0,last:performance.now(),ended:false,shots:0,makes:0,drag:null,hc:0,left:30,netT:-9};
  mgFrame();
}
function mgBind(){
  const cv=$('mgCanvas'); cv.style.touchAction='none';
  const pt=e=>{ const r=cv.getBoundingClientRect(); return {x:(e.clientX-r.left)*cv.width/r.width,y:(e.clientY-r.top)*cv.height/r.height}; };
  cv.addEventListener('pointerdown',e=>{ const g=MG.run; if(!g||g.ended||g.ball) return; e.preventDefault(); try{cv.setPointerCapture(e.pointerId);}catch{} g.drag={s:pt(e),c:pt(e)}; });
  cv.addEventListener('pointermove',e=>{ const g=MG.run; if(g&&g.drag) g.drag.c=pt(e); });
  cv.addEventListener('pointerup',e=>{ const g=MG.run; if(!g||!g.drag) return; const s=g.drag.s,c=pt(e); g.drag=null;
    const aim=mgAim(s,c); if(!aim||g.ball||g.ended) return; mgLaunch(g,aim); });
  cv.addEventListener('pointercancel',()=>{ if(MG.run) MG.run.drag=null; });
}
function mgAim(s,c){ const dx=c.x-s.x, dy=s.y-c.y; if(dy<25) return null;
  return {tx:Math.max(-2.6,Math.min(2.6,dx*.0145)), tz:Math.max(-3,Math.min(6,MG3.sz-dy*(MG3.sz/260)))}; }
function mgLaunch(g,a){
  const T=1.0, S={x:0,y:MG3.sy,z:MG3.sz};
  g.ball={p:{...S},pp:{...S},v:{x:(a.tx-S.x)/T,y:(MG3.rimY-S.y+.5*MG3.G*T*T)/T,z:(a.tz-S.z)/T},t:0,scored:false,touched:false,resolved:false,rest:.55,spin:0,hoop:mgHoop(g)};
  g.shots++;
}
function mgStep(g,dt){
  const b=g.ball, h=b.hoop, R=MG3.R, br=MG3.br, rimY=MG3.rimY;
  b.t+=dt; b.pp={...b.p};
  b.v.y-=MG3.G*dt; b.p.x+=b.v.x*dt; b.p.y+=b.v.y*dt; b.p.z+=b.v.z*dt; b.spin+=dt*6;
  // tauler
  const bz=h.z-.42;
  if(b.pp.z-br>=bz && b.p.z-br<bz && Math.abs(b.p.x-h.x)<1.3 && b.p.y>rimY-.2 && b.p.y<rimY+1.25){ b.p.z=bz+br; b.v.z=Math.abs(b.v.z)*.55; b.v.x*=.9; b.touched=true; }
  // anella: 24 punts de col·lisió
  for(let i=0;i<24;i++){ const a=i*Math.PI/12, rx=h.x+R*Math.cos(a), rz=h.z+R*Math.sin(a);
    const dx=b.p.x-rx, dy=b.p.y-rimY, dz=b.p.z-rz, d=Math.hypot(dx,dy,dz), m=br+.035;
    if(d<m&&d>1e-6){ const nx=dx/d,ny=dy/d,nz=dz/d, vn=b.v.x*nx+b.v.y*ny+b.v.z*nz;
      b.p.x=rx+nx*m; b.p.y=rimY+ny*m; b.p.z=rz+nz*m;
      if(vn<0){ const k=(1+.55)*vn; b.v.x-=k*nx; b.v.y-=k*ny; b.v.z-=k*nz; b.v.x*=.97; b.v.z*=.97; }
      b.touched=true; } }
  // cistella: creua el pla de l'anella cap avall dins del cercle
  if(!b.scored && b.pp.y>rimY && b.p.y<=rimY && b.v.y<0 && Math.hypot(b.p.x-h.x,b.p.z-h.z)<R-.05){ b.scored=true; g.netT=performance.now(); }
  if(b.scored && b.p.y<rimY && b.p.y>rimY-.6){ b.v.x*=1-9*dt; b.v.z*=1-9*dt; if(b.v.y<-3.2) b.v.y=-3.2; }
  if(b.p.y<br){ b.p.y=br; b.v.y=-b.v.y*.5; b.v.x*=.8; b.v.z*=.8; }
  if(!b.resolved){
    if(b.scored && b.p.y<rimY-.55){ b.resolved=true; g.streak++; const pts=2+Math.min(3,g.streak-1); g.score+=pts; g.makes++;
      g.msg=(b.touched?'✅ ':'💦 Swish! ')+'+'+pts+(g.streak>=3?' 🔥':''); g.msgT=performance.now(); }
    else if(!b.scored && (b.p.y<=br+.01 || b.t>3.5)){ b.resolved=true; g.streak=0; g.msg=b.touched?'Ha tocat el ferro…':'Fallat'; g.msgT=performance.now(); }
  }
}
function mgFrame(){
  const g=MG.run; if(!g) return; const now=performance.now(), dt=Math.min(.05,(now-g.last)/1000); g.last=now;
  if(!g.ball) g.hc+=dt;
  const left=Math.max(0,30-(now-g.t0)/1000); g.left=left;
  if(g.ball){ let r=dt; while(r>1e-6){ const s=Math.min(r,1/120); mgStep(g,s); r-=s; }
    if(g.ball.resolved){ g.ball.rest-=dt; if(g.ball.rest<=0) g.ball=null; } }
  mgDraw(g,left);
  $('mgTime').textContent=Math.ceil(left); $('mgScore').textContent=g.score; $('mgStreak').textContent=g.streak;
  if(left<=0&&!g.ball&&!g.ended){ g.ended=true; MG.run=null; mgFinish(g); return; }
  MG.raf=requestAnimationFrame(mgFrame);
}
function mgPoly(c,pts,close){ c.beginPath(); pts.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y)); if(close) c.closePath(); }
function mgDraw(g,left){
  const cv=$('mgCanvas'); if(!cv) return; const c=cv.getContext('2d'), W=360,H=520, P=mgP, rimY=MG3.rimY;
  const h=(g&&g.ball&&g.ball.hoop)||(g?mgHoop(g):{x:0,z:0});
  // paret + terra
  const wall=P(0,0,-4).y;
  let gr=c.createLinearGradient(0,0,0,wall); gr.addColorStop(0,'#021a12'); gr.addColorStop(1,'#0f3a28'); c.fillStyle=gr; c.fillRect(0,0,W,H);
  gr=c.createLinearGradient(0,wall,0,H); gr.addColorStop(0,'#b97a43'); gr.addColorStop(1,'#d9a064'); c.fillStyle=gr; c.fillRect(0,wall,W,H-wall);
  { const w=[P(-3.2,.5,-4),P(3.2,.5,-4),P(3.2,1.6,-4),P(-3.2,1.6,-4)]; c.fillStyle='#0f6b46'; mgPoly(c,w,true); c.fill(); c.strokeStyle='#e8762c'; c.lineWidth=3; c.stroke();
    const k=P(0,1.05,-4).k, ct=P(0,1.05,-4); c.font='800 '+Math.round(k*.62)+'px system-ui,sans-serif'; c.textAlign='center'; c.textBaseline='middle'; c.fillStyle='#fff'; c.fillText('CB ALELLA',ct.x,ct.y+1); c.textBaseline='alphabetic'; }
  // zona (pintura) i línies
  c.fillStyle='rgba(15,107,70,.55)'; mgPoly(c,[P(-2.45,0,-1.2),P(2.45,0,-1.2),P(2.45,0,MG3.sz),P(-2.45,0,MG3.sz)],true); c.fill();
  c.strokeStyle='rgba(255,255,255,.85)'; c.lineWidth=2; mgPoly(c,[P(-2.45,0,-1.2),P(2.45,0,-1.2),P(2.45,0,MG3.sz),P(-2.45,0,MG3.sz)],true); c.stroke();
  const arc=[]; for(let i=0;i<=24;i++){ const a=Math.PI+i*Math.PI/24; arc.push(P(1.8*Math.cos(a),0,MG3.sz+1.8*Math.sin(a)*-1)); } c.stroke(); mgPoly(c,arc,false); c.stroke();
  // tauler
  const bz=h.z-.42, q=[P(h.x-1.3,rimY-.2,bz),P(h.x+1.3,rimY-.2,bz),P(h.x+1.3,rimY+1.25,bz),P(h.x-1.3,rimY+1.25,bz)];
  c.fillStyle='rgba(255,255,255,.92)'; mgPoly(c,q,true); c.fill(); c.strokeStyle='#0f6b46'; c.lineWidth=4; c.stroke();
  c.strokeStyle='#e8762c'; c.lineWidth=2.5; mgPoly(c,[P(h.x-.45,rimY,bz),P(h.x+.45,rimY,bz),P(h.x+.45,rimY+.65,bz),P(h.x-.45,rimY+.65,bz)],true); c.stroke();
  // anella (part del darrere)
  const ring=a0=>{ const p=[]; for(let i=0;i<=16;i++){ const a=a0+i*Math.PI/16; p.push(P(h.x+MG3.R*Math.cos(a),rimY,h.z+MG3.R*Math.sin(a))); } return p; };
  const kk=P(h.x,rimY,h.z).k;
  c.strokeStyle='#e8762c'; c.lineWidth=Math.max(3,kk*.045); c.lineCap='round'; mgPoly(c,ring(Math.PI),false); c.stroke();
  // ombra de la pilota a terra
  const b=g&&g.ball, S={x:0,y:MG3.sy,z:MG3.sz};
  const pos=b?b.p:(g&&!g.ended?S:null);
  if(pos){ const sp=P(pos.x,0,pos.z), r=MG3.br*sp.k, al=Math.max(.08,.3-pos.y*.06); c.fillStyle=`rgba(0,0,0,${al})`; c.beginPath(); c.ellipse(sp.x,sp.y,r*1.1,r*.35,0,0,7); c.fill(); }
  // pilota
  if(pos){ const sp=P(pos.x,pos.y,pos.z), r=MG3.br*sp.k, sx=sp.x, sy=sp.y;
    const bg=c.createRadialGradient(sx-r*.35,sy-r*.35,r*.1,sx,sy,r); bg.addColorStop(0,'#ffab5c'); bg.addColorStop(1,'#d2581a'); c.fillStyle=bg; c.beginPath(); c.arc(sx,sy,r,0,7); c.fill();
    const sa=b?b.spin:0; c.strokeStyle='#5a2a0c'; c.lineWidth=Math.max(1,r*.07); c.beginPath(); c.arc(sx,sy,r,0,7);
    c.moveTo(sx-r*Math.cos(sa),sy-r*Math.sin(sa)); c.lineTo(sx+r*Math.cos(sa),sy+r*Math.sin(sa));
    c.moveTo(sx-r*Math.sin(sa),sy+r*Math.cos(sa)); c.lineTo(sx+r*Math.sin(sa),sy-r*Math.cos(sa)); c.stroke(); }
  // anella (part del davant) i xarxa
  c.strokeStyle='#e8762c'; c.lineWidth=Math.max(3,kk*.045); mgPoly(c,ring(0),false); c.stroke();
  const sw=g&&performance.now()-g.netT<450?1.18:1;
  c.strokeStyle='rgba(255,255,255,.75)'; c.lineWidth=Math.max(1,kk*.018);
  for(let i=0;i<12;i++){ const a=i*Math.PI/6, a2=a+.25, R=MG3.R;
    mgPoly(c,[P(h.x+R*Math.cos(a),rimY,h.z+R*Math.sin(a)),P(h.x+R*.8*sw*Math.cos(a2),rimY-.26,h.z+R*.8*sw*Math.sin(a2)),P(h.x+R*.58*sw*Math.cos(a),rimY-.45,h.z+R*.58*sw*Math.sin(a))],false); c.stroke(); }
  const nr=[]; for(let i=0;i<=24;i++){ const a=i*Math.PI/12; nr.push(P(h.x+MG3.R*.8*sw*Math.cos(a),rimY-.26,h.z+MG3.R*.8*sw*Math.sin(a))); } mgPoly(c,nr,false); c.stroke();
  // guia: anell on apuntes
  if(g&&g.drag){ const aim=mgAim(g.drag.s,g.drag.c), s0=P(S.x,S.y,S.z);
    if(aim){ const tp=P(aim.tx,rimY,aim.tz), rr=MG3.R*tp.k; c.strokeStyle='rgba(255,255,255,.9)'; c.setLineDash([5,5]); c.lineWidth=2;
      c.beginPath(); c.ellipse(tp.x,tp.y,rr,rr*.38,0,0,7); c.stroke(); c.beginPath(); c.moveTo(s0.x,s0.y); c.quadraticCurveTo((s0.x+tp.x)/2,Math.min(s0.y,tp.y)-70,tp.x,tp.y); c.stroke(); c.setLineDash([]); } }
  if(g&&g.msg&&performance.now()-g.msgT<900){ c.font='bold 30px system-ui,sans-serif'; c.textAlign='center'; c.fillStyle='#fff'; c.strokeStyle='rgba(0,0,0,.6)'; c.lineWidth=5; c.strokeText(g.msg,180,300); c.fillText(g.msg,180,300); }
  if(g&&!g.shots&&!g.ball&&left>28){ c.font='600 14px system-ui,sans-serif'; c.textAlign='center'; c.fillStyle='rgba(255,255,255,.95)'; c.fillText('⬆ Llisca cap amunt per llançar',180,505); }
}
async function mgFinish(g){
  const gm=(MGX[g.game]||['who','hl','mem'].includes(g.game))?g.game:'fts', sc=Math.min(gm==='fts'?150:400,Math.max(0,g.score));
  let msg=MGX[gm]?`${g.makes} ${MGX[gm].unit} · ${sc} punts.`:gm==='who'?`${g.makes} encerts de ${g.shots} fotos · ${sc} punts.`:gm==='hl'?`${g.makes} encerts de ${g.shots} comparacions · ${sc} punts.`:gm==='mem'?`${g.makes} parelles en ${g.shots} intents · ${sc} punts.`:`${g.makes} cistelles de ${g.shots} llançaments · ${sc} punts.`, title=sc>=(gm==='fts'?30:150)?'Increïble!':sc>=(gm==='fts'?15:70)?'Bona partida!':'Fi de la partida';
  mgShowOver(title,msg+' Desant…','Torna-hi');
  try{
    const r=await lgCall('submit_minigame_score',{p_game:gm,p_score:sc});
    MG.bests[gm]=r.best; MG.best=r.best; if(MG.game===gm) $('mgBest').textContent=r.best;
    if(r.new_record&&sc>0){ title='🏆 Nou rècord!'; confetti(); }
    mgShowOver(title,msg+` El teu rècord: ${r.best}.`+(r.pack_earned?' 🎁 Has guanyat un sobre de cromos!':''),'Torna-hi'); mgHomeCard(); if(r.pack_earned&&typeof loadCards==='function') loadCards();
  }catch(e){ mgShowOver(title,msg+' '+(/ràpid/i.test(e.message)?'Espera uns segons per desar la puntuació i torna a jugar.':'No s’ha pogut desar ('+e.message+').'),'Torna-hi'); }
}
async function mgHomeCard(){
  for(const [gm,id] of [['fts','mgBestHome'],['who','mgBestWho'],['hl','mgBestHl'],['mem','mgBestMem'],['ord','mgBestOrd'],['eq','mgBestEq'],['vf','mgBestVf'],['tap','mgBestTap']]){
    const el=$(id); if(!el) continue;
    try{ const d=await lgCall('get_minigame_ranking',{p_game:gm}); const me=((d&&d.top)||[]).find(r=>r.me);
      if(me){ MG.bests[gm]=me.best; el.textContent=`El teu rècord: ${me.best} pts · posició ${me.pos}`; if(MG.game===gm){ const bb=$('mgBest'); if(bb) bb.textContent=me.best; } }
      else el.textContent='Encara no has jugat. A per la primera puntuació!'; }catch{ el.textContent='Només diversió: no suma punts al Fantasy.'; }
  }
}
function initMinigames(){ for(const [id,gm] of [['mgOrdBtn','ord'],['mgEqBtn','eq'],['mgVfBtn','vf'],['mgTapBtn','tap']]){ const x=$(id); if(x&&!x._mg){ x._mg=1; x.onclick=()=>mgOpen(gm); } } const mm=$('mgMemBtn'); if(mm&&!mm._mg){ mm._mg=1; mm.onclick=()=>mgOpen('mem'); } const h=$('mgHlBtn'); if(h&&!h._mg){ h._mg=1; h.onclick=()=>mgOpen('hl'); } const b=$('mgPlayBtn'), w=$('mgWhoBtn'); if(b&&!b._mg){ b._mg=1; b.onclick=()=>mgOpen('fts'); } if(w&&!w._mg){ w._mg=1; w.onclick=()=>mgOpen('who'); } mgHomeCard(); }
/* ===== Joc "Qui és?" (foto → nom, 30 s) ===== */
function whoName(x){ const t=s=>String(s||'').toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase()).trim(); return (t(x.name)+' '+t(x.surname)).trim(); }
function whoPool(){
  const seen=new Set(), out=[];
  (state.players||[]).filter(p=>p.photo_url&&String(p.photo_url).trim().length>4&&!/logo|placeholder/i.test(String(p.photo_url))&&p.is_active!==false).forEach(p=>out.push({id:'p'+p.id,photo:p.photo_url,name:whoName(p),k:'p'}));
  (state.coaches||[]).filter(c=>c.is_active!==false).forEach(c=>out.push({id:'c'+c.id,photo:cdCoachPhoto(c),name:whoName(c),k:'c'}));
  return out.filter(x=>x.name&&!seen.has(x.name.toLowerCase())&&seen.add(x.name.toLowerCase()));
}
function whoShuffle(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
function whoStop(){ const g=MG.run; if(g&&g.timer) clearInterval(g.timer); if(MG.whoT) clearTimeout(MG.whoT); }
function whoStart(){
  mgEnsureDom(); whoStop(); $('mgOver').style.display='none';
  const pool=whoPool();
  if(pool.length<6){ MG.run=null; mgShowOver('Encara no es pot jugar','Falten fotos de jugadors per poder fer aquest joc.','Torna-ho a provar'); return; }
  const g={game:'who',pool,order:whoShuffle(pool.slice()),i:0,score:0,streak:0,makes:0,shots:0,t0:performance.now(),ended:false,lock:false,bad:new Set(),cur:null};
  MG.run=g; $('mgScore').textContent=0; $('mgStreak').textContent=0;
  g.timer=setInterval(()=>whoTick(g),200); whoTick(g); whoNext(g);
}
function whoTick(g){
  if(MG.run!==g) return clearInterval(g.timer);
  const left=Math.max(0,(g.dur||30)-(performance.now()-g.t0)/1000); $('mgTime').textContent=Math.ceil(left);
  if(left<=0&&!g.ended){ g.ended=true; clearInterval(g.timer); if(MG.whoT) clearTimeout(MG.whoT); MG.run=null; mgFinish(g); }
}
function whoNext(g){
  if(MG.run!==g||g.ended) return;
  let tries=0, q=null;
  while(tries++<g.order.length+1){ const c=g.order[g.i++%g.order.length]; if(!g.bad.has(c.id)){ q=c; break; } }
  if(!q) return;
  const same=g.pool.filter(x=>x.id!==q.id&&x.k===q.k), other=g.pool.filter(x=>x.id!==q.id&&x.k!==q.k);
  const dis=whoShuffle(same.slice()).concat(whoShuffle(other.slice())).slice(0,3);
  const opts=whoShuffle([q].concat(dis));
  const im=new Image();
  im.onerror=()=>{ g.bad.add(q.id); whoNext(g); };
  im.onload=()=>{
    if(MG.run!==g||g.ended) return;
    const qy=0, qx=Math.random()<.5?1:0; /* només es veu una quarta part: sempre de la meitat de dalt (hi ha la cara), esquerra o dreta */
    g.cur={q,opts}; g.lock=false;
    $('mgWhoBox').innerHTML=`<div class="who-q">Quina persona és?</div><div class="who-img" id="whoImg"><img src="${escapeHtml(q.photo)}" alt="" style="left:${qx?-100:0}%;top:${qy?-100:0}%"></div><div class="who-pop" id="whoPop"></div><div class="who-opts">${opts.map((o,i)=>`<button type="button" data-wo="${i}">${escapeHtml(o.name)}</button>`).join('')}</div>`;
  };
  im.src=q.photo;
}
function whoPick(btn){
  const g=MG.run; if(!g||g.game!=='who'||g.lock||g.ended||!g.cur) return; g.lock=true; g.shots++;
  const wi=$('whoImg'); if(wi) wi.classList.add('rev');
  const i=Number(btn.dataset.wo), ok=g.cur.opts[i].id===g.cur.q.id, pop=$('whoPop');
  if(ok){ g.streak++; const pts=10+Math.min(5,g.streak-1); g.score+=pts; g.makes++; btn.classList.add('ok'); if(pop) pop.textContent='+'+pts+(g.streak>=3?' 🔥':''); }
  else { g.streak=0; btn.classList.add('bad'); const k=g.cur.opts.findIndex(o=>o.id===g.cur.q.id); const c=$('mgWhoBox').querySelector(`[data-wo="${k}"]`); if(c) c.classList.add('ok'); if(pop) pop.textContent='Era '+g.cur.q.name; }
  $('mgScore').textContent=g.score; $('mgStreak').textContent=g.streak;
  MG.whoT=setTimeout(()=>whoNext(g),ok?450:1000);
}
/* ===== Joc "Més o menys" (dos jugadors: qui té més punts / més valor, 30 s) ===== */
async function hlStart(){
  mgEnsureDom(); whoStop(); $('mgOver').style.display='none';
  const pts={}; try{ const r=await rpc('get_player_points',{}); if(r&&r.ok) Object.assign(pts,await r.json().catch(()=>({}))); }catch{}
  const all=(state.players||[]).filter(p=>p.is_active!==false).map(p=>({id:p.id,name:whoName(p),photo:p.photo_url||'logo.png',team:teamName(p.real_team_id)||'',pts:pts[p.id]!==undefined&&pts[p.id]!==null?Number(pts[p.id]):null,val:Number(p.current_value)})).filter(x=>x.name);
  const byVal=all.filter(x=>Number.isFinite(x.val)&&x.val>0), byPts=all.filter(x=>x.pts!==null&&Number.isFinite(x.pts));
  const okP=new Set(byPts.map(x=>x.pts)).size>=3&&byPts.length>=4, okV=new Set(byVal.map(x=>x.val)).size>=4&&byVal.length>=6;
  if(!okP&&!okV){ MG.run=null; mgShowOver('Encara no es pot jugar','Falten dades de jugadors per fer aquest joc.','Torna-ho a provar'); return; }
  const g={game:'hl',dur:60,byVal:okV?byVal:[],byPts:okP?byPts:[],score:0,streak:0,makes:0,shots:0,t0:performance.now(),ended:false,lock:false,cur:null};
  MG.run=g; $('mgScore').textContent=0; $('mgStreak').textContent=0;
  g.timer=setInterval(()=>whoTick(g),200); whoTick(g); hlNext(g);
}
function hlNext(g){
  if(MG.run!==g||g.ended) return;
  const mode=g.byPts.length?'pts':'val', list=mode==='pts'?g.byPts:g.byVal, key=mode;
  const a=list[Math.floor(Math.random()*list.length)];
  let cands=[]; for(let i=0;i<30&&cands.length<4;i++){ const b=list[Math.floor(Math.random()*list.length)]; if(b.id!==a.id&&b[key]!==a[key]&&!cands.includes(b)) cands.push(b); }
  if(!cands.length){ return hlNext(g); }
  cands.sort((x,y)=>Math.abs(x[key]-a[key])-Math.abs(y[key]-a[key])); const b=cands[0];
  const pair=Math.random()<.5?[a,b]:[b,a]; g.cur={mode,pair}; g.lock=false;
  $('mgWhoBox').innerHTML=`<div class="who-q">Qui té més ${mode==='pts'?'punts al Fantasy':'valor de mercat'}?</div><div class="hl-pair">${pair.map((o,i)=>`<button type="button" class="hl-c" data-ho="${i}"><span class="hl-ph"><img src="${escapeHtml(o.photo)}" alt="" onerror="this.onerror=null;this.src='logo.png'"></span><b>${escapeHtml(o.name)}</b><small>${escapeHtml(o.team)}</small><em class="hl-v">&nbsp;</em></button>`).join('')}</div><div class="who-pop" id="whoPop"></div>`;
}
function hlPick(btn){
  const g=MG.run; if(!g||g.game!=='hl'||g.lock||g.ended||!g.cur) return; g.lock=true; g.shots++;
  const {mode,pair}=g.cur, i=Number(btn.dataset.ho), win=pair[0][mode]>pair[1][mode]?0:1, ok=i===win, pop=$('whoPop');
  const fmtv=o=>mode==='pts'?f1(o.pts)+' pts':money(o.val);
  $('mgWhoBox').querySelectorAll('[data-ho]').forEach(b=>{ const k=Number(b.dataset.ho); b.querySelector('.hl-v').textContent=fmtv(pair[k]); if(k===win) b.classList.add('ok'); });
  if(ok){ g.streak++; const pts=10+Math.min(5,g.streak-1); g.score+=pts; g.makes++; if(pop) pop.textContent='+'+pts+(g.streak>=3?' 🔥':''); }
  else { g.streak=0; btn.classList.add('bad'); if(pop) pop.textContent='Ho sento!'; }
  $('mgScore').textContent=g.score; $('mgStreak').textContent=g.streak;
  MG.whoT=setTimeout(()=>hlNext(g),ok?1600:2400);
}
/* ===== Joc "Memòria de cares" (parelles de fotos, 1 minut) ===== */
async function memStart(){
  mgEnsureDom(); whoStop(); $('mgOver').style.display='none';
  const pool=whoShuffle(whoPool()).slice(0,22);
  if(pool.length<6){ MG.run=null; mgShowOver('Encara no es pot jugar','Falten fotos de jugadors per poder fer aquest joc.','Torna-ho a provar'); return; }
  const g={game:'mem',dur:60,score:0,streak:0,makes:0,shots:0,boards:0,ended:false,lock:false,ok:[],t0:performance.now(),sel:[],cards:[],matched:0};
  MG.run=g; $('mgWhoBox').innerHTML='<div class="who-q">Carregant fotos…</div>'; $('mgScore').textContent=0; $('mgStreak').textContent=0; $('mgTime').textContent=60;
  await Promise.all(pool.map(c=>new Promise(res=>{ const im=new Image(), t=setTimeout(res,3500); im.onload=()=>{ clearTimeout(t); g.ok.push(c); res(); }; im.onerror=()=>{ clearTimeout(t); res(); }; im.src=c.photo; })));
  if(MG.run!==g) return;
  if(g.ok.length<6){ MG.run=null; mgShowOver('Encara no es pot jugar','No s’han pogut carregar prou fotos. Torna-ho a provar.','Torna-ho a provar'); return; }
  g.t0=performance.now(); g.timer=setInterval(()=>whoTick(g),200); memBoard(g);
}
function memBoard(g){
  if(MG.run!==g||g.ended) return;
  const pick=whoShuffle(g.ok.slice()).slice(0,6);
  g.cards=whoShuffle(pick.concat(pick).map(c=>({id:c.id,c}))); g.sel=[]; g.lock=false; g.matched=0;
  $('mgWhoBox').innerHTML=`<div class="who-q">Troba les parelles</div><div class="mem-grid">${g.cards.map((o,i)=>`<button type="button" class="mem-c" data-mi="${i}" aria-label="Carta ${i+1}"><span class="mem-in"><span class="mem-back">🏀</span><span class="mem-front"><img src="${escapeHtml(o.c.photo)}" alt=""><small>${escapeHtml(o.c.name)}</small></span></span></button>`).join('')}</div><div class="who-pop" id="whoPop"></div>`;
}
function memPick(btn){
  const g=MG.run; if(!g||g.game!=='mem'||g.lock||g.ended) return;
  const i=Number(btn.dataset.mi), cd=g.cards[i]; if(!cd||btn.classList.contains('open')||btn.classList.contains('done')) return;
  btn.classList.add('open'); g.sel.push(i); if(g.sel.length<2) return;
  const [a,b]=g.sel, ba=$('mgWhoBox').querySelector(`[data-mi="${a}"]`), bb=$('mgWhoBox').querySelector(`[data-mi="${b}"]`), pop=$('whoPop'); g.shots++;
  if(g.cards[a].id===g.cards[b].id){
    g.sel=[]; g.matched++; g.makes++; g.streak++; const pts=10+Math.min(5,g.streak-1); g.score+=pts;
    ba.classList.add('done'); bb.classList.add('done'); let txt='+'+pts+(g.streak>=3?' 🔥':'');
    if(g.matched>=6){ g.score+=20; g.boards++; txt='+'+(pts+20)+' · Taulell complet!'; g.lock=true; MG.whoT=setTimeout(()=>memBoard(g),1100); }
    if(pop) pop.textContent=txt;
  } else {
    g.streak=0; g.lock=true; if(pop) pop.textContent='';
    MG.whoT=setTimeout(()=>{ if(MG.run!==g||g.ended) return; ba.classList.remove('open'); bb.classList.remove('open'); g.sel=[]; g.lock=false; },800);
  }
  $('mgScore').textContent=g.score; $('mgStreak').textContent=g.streak;
}

/* ===== Minijocs nous: Ordena'ls, De quin equip?, Vertader o fals, Pilota ràpida ===== */
function xPlayers(){ return (state.players||[]).filter(p=>p.is_active!==false&&p.photo_url&&String(p.photo_url).trim().length>4&&!/logo|placeholder/i.test(String(p.photo_url))).map(p=>({id:p.id,name:whoName(p),photo:p.photo_url,tid:p.real_team_id,team:teamName(p.real_team_id)||'',val:Number(p.current_value),num:p.shirt_number===null||p.shirt_number===undefined||p.shirt_number===''?null:Math.round(Number(p.shirt_number))})).filter(x=>x.name&&x.team); }
function xNo(msg){ MG.run=null; mgShowOver('Encara no es pot jugar',msg||'Falten dades de jugadors per fer aquest joc.','Torna-ho a provar'); }
function xBegin(game,extra){ mgEnsureDom(); whoStop(); $('mgOver').style.display='none'; const g=Object.assign({game,dur:MGX[game].dur,score:0,streak:0,makes:0,shots:0,t0:performance.now(),ended:false,lock:false,cur:null},extra||{}); MG.run=g; $('mgScore').textContent=0; $('mgStreak').textContent=0; $('mgTime').textContent=g.dur; return g; }
function xHud(g){ $('mgScore').textContent=Math.max(0,g.score); $('mgStreak').textContent=g.streak; }
function xBonus(g){ return 10+Math.min(5,g.streak-1); }
/* --- Ordena'ls --- */
function ordStart(){
  const pool=xPlayers().filter(x=>Number.isFinite(x.val)&&x.val>0);
  if(pool.length<8||new Set(pool.map(x=>x.val)).size<5) return xNo();
  const g=xBegin('ord',{pool}); g.timer=setInterval(()=>whoTick(g),200); ordNext(g);
}
function ordNext(g){
  if(MG.run!==g||g.ended) return;
  const sh=whoShuffle(g.pool.slice()), items=[]; for(const p of sh){ if(!items.some(i=>i.val===p.val)) items.push(p); if(items.length===4) break; }
  if(items.length<4) return xNo();
  g.cur={items,sorted:items.slice().sort((a,b)=>b.val-a.val),k:0,done:new Set()}; g.lock=false;
  $('mgWhoBox').innerHTML=`<div class="who-q">Toca’ls del MÉS al MENYS valor</div><div class="hl-pair ord-grid">${items.map((o,i)=>`<button type="button" class="hl-c" data-oo="${i}"><span class="hl-ph"><img src="${escapeHtml(o.photo)}" alt="" onerror="this.onerror=null;this.src='logo.png'"></span><b>${escapeHtml(o.name)}</b><small>${escapeHtml(o.team)}</small><em class="hl-v">&nbsp;</em></button>`).join('')}</div><div class="who-pop" id="whoPop"></div>`;
}
function ordPick(btn){
  const g=MG.run; if(!g||g.game!=='ord'||g.lock||g.ended||!g.cur) return; const c=g.cur, i=Number(btn.dataset.oo); if(c.done.has(i)) return; const o=c.items[i], pop=$('whoPop');
  const show=b=>{ const k=Number(b.dataset.oo); b.querySelector('.hl-v').textContent=money(c.items[k].val); };
  if(o.id===c.sorted[c.k].id){
    c.done.add(i); c.k++; g.score+=3; btn.classList.add('ok'); show(btn); btn.querySelector('.hl-v').textContent=c.k+'r · '+money(o.val);
    if(c.k>=4){ g.lock=true; g.shots++; g.makes++; g.streak++; const pts=xBonus(g); g.score+=pts; if(pop) pop.textContent='+'+(pts+12)+(g.streak>=3?' 🔥':''); MG.whoT=setTimeout(()=>ordNext(g),1100); }
    else if(pop) pop.textContent='+3';
  } else {
    g.lock=true; g.shots++; g.streak=0; btn.classList.add('bad'); $('mgWhoBox').querySelectorAll('[data-oo]').forEach(show); if(pop) pop.textContent='Ordre correcte: '+c.sorted.map(x=>x.name.split(' ')[0]).join(' › '); MG.whoT=setTimeout(()=>ordNext(g),2600);
  }
  xHud(g);
}
/* --- De quin equip? --- */
function eqStart(){
  const pool=xPlayers(); if(pool.length<8||new Set(pool.map(x=>x.tid)).size<4) return xNo();
  const g=xBegin('eq',{pool,order:whoShuffle(pool.slice()),i:0,teams:[...new Map(pool.map(x=>[String(x.tid),x.team])).values()]}); g.timer=setInterval(()=>whoTick(g),200); eqNext(g);
}
function eqNext(g){
  if(MG.run!==g||g.ended) return;
  const q=g.order[g.i++%g.order.length], dis=whoShuffle(g.teams.filter(t=>t!==q.team)).slice(0,3), opts=whoShuffle([q.team].concat(dis));
  g.cur={q,opts}; g.lock=false;
  $('mgWhoBox').innerHTML=`<div class="who-q">A quin equip juga?</div><div class="eq-ph"><span class="hl-ph" style="width:min(60vw,190px)"><img src="${escapeHtml(q.photo)}" alt="" onerror="this.onerror=null;this.src='logo.png'"></span><b>${escapeHtml(q.name)}</b></div><div class="who-pop" id="whoPop"></div><div class="who-opts">${opts.map((o,i)=>`<button type="button" data-eo="${i}">${escapeHtml(o)}</button>`).join('')}</div>`;
}
function eqPick(btn){
  const g=MG.run; if(!g||g.game!=='eq'||g.lock||g.ended||!g.cur) return; g.lock=true; g.shots++;
  const i=Number(btn.dataset.eo), ok=g.cur.opts[i]===g.cur.q.team, pop=$('whoPop');
  if(ok){ g.streak++; const pts=xBonus(g); g.score+=pts; g.makes++; btn.classList.add('ok'); if(pop) pop.textContent='+'+pts+(g.streak>=3?' 🔥':''); }
  else { g.streak=0; btn.classList.add('bad'); const k=g.cur.opts.indexOf(g.cur.q.team), c=$('mgWhoBox').querySelector(`[data-eo="${k}"]`); if(c) c.classList.add('ok'); if(pop) pop.textContent='Juga a '+g.cur.q.team; }
  xHud(g); MG.whoT=setTimeout(()=>eqNext(g),ok?450:1300);
}
/* --- Vertader o fals --- */
function vfStart(){
  const pool=xPlayers(); if(pool.length<8||new Set(pool.map(x=>x.tid)).size<3) return xNo();
  const g=xBegin('vf',{pool,teams:[...new Map(pool.map(x=>[String(x.tid),x.team])).values()]}); g.timer=setInterval(()=>whoTick(g),200); vfNext(g);
}
function vfNext(g){
  if(MG.run!==g||g.ended) return;
  const p=g.pool[Math.floor(Math.random()*g.pool.length)], truth=Math.random()<.5, kinds=['team','val']; if(p.num!==null&&p.num>=0) kinds.push('num','num');
  const kind=kinds[Math.floor(Math.random()*kinds.length)]; let text,real;
  if(kind==='team'){ const t=truth?p.team:whoShuffle(g.teams.filter(x=>x!==p.team))[0]; text=`${p.name} juga a ${t}.`; real=`Juga a ${p.team}`; }
  else if(kind==='num'){ let n=p.num; if(!truth){ do{ n=Math.max(0,Math.min(99,p.num+(Math.random()<.5?-1:1)*(1+Math.floor(Math.random()*8)))); }while(n===p.num); } text=`${p.name} porta el dorsal #${n}.`; real=`Porta el #${p.num}`; }
  else { const v=Math.round(p.val*10)/10; const th=truth?Math.max(0.1,Math.round(p.val*(0.6+Math.random()*0.3)*10)/10):Math.round(p.val*(1.1+Math.random()*0.3)*10)/10; if(!Number.isFinite(v)||th===v||!Number.isFinite(th)) return vfNext(g); text=`El valor de ${p.name} és superior a ${money(th)}.`; real=`Val ${money(p.val)}`; }
  g.cur={truth,real}; g.lock=false;
  $('mgWhoBox').innerHTML=`<div class="who-q">Vertader o fals?</div><div class="eq-ph"><span class="hl-ph" style="width:min(50vw,150px)"><img src="${escapeHtml(p.photo)}" alt="" onerror="this.onerror=null;this.src='logo.png'"></span><p class="vf-t">${escapeHtml(text)}</p></div><div class="who-pop" id="whoPop"></div><div class="who-opts"><button type="button" data-vo="1">✅ Vertader</button><button type="button" data-vo="0">❌ Fals</button></div>`;
}
function vfPick(btn){
  const g=MG.run; if(!g||g.game!=='vf'||g.lock||g.ended||!g.cur) return; g.lock=true; g.shots++;
  const ans=btn.dataset.vo==='1', ok=ans===g.cur.truth, pop=$('whoPop');
  if(ok){ g.streak++; const pts=xBonus(g); g.score+=pts; g.makes++; btn.classList.add('ok'); if(pop) pop.textContent='+'+pts+(g.streak>=3?' 🔥':''); }
  else { g.streak=0; btn.classList.add('bad'); if(pop) pop.textContent=(g.cur.truth?'Era vertader':'Era fals')+' · '+g.cur.real; }
  xHud(g); MG.whoT=setTimeout(()=>vfNext(g),ok?450:1500);
}
/* --- Pilota ràpida --- */
function tapStart(){
  const g=xBegin('tap',{cells:Array(12).fill(null),next:0});
  $('mgWhoBox').innerHTML=`<div class="who-q">Toca les 🏀! Evita les 🟥</div><div class="tap-grid">${Array.from({length:12},(_,i)=>`<button type="button" class="tap-c" data-to="${i}" aria-label="Casella ${i+1}"></button>`).join('')}</div><div class="who-pop" id="whoPop"></div>`;
  g.t0=performance.now(); g.timer=setInterval(()=>tapTick(g),100);
}
function tapPaint(i,c){ const b=$('mgWhoBox').querySelector(`[data-to="${i}"]`); if(!b) return; b.className='tap-c'+(c?(c.type==='ball'?' ball':' foul'):''); b.textContent=c?(c.type==='ball'?'🏀':'🟥'):''; }
function tapTick(g){
  if(MG.run!==g) return clearInterval(g.timer);
  const now=performance.now(), el=(now-g.t0)/1000;
  g.cells.forEach((c,i)=>{ if(c&&now>c.exp){ if(c.type==='ball'){ g.streak=0; xHud(g); } g.cells[i]=null; tapPaint(i,null); } });
  if(!g.ended&&now>=g.next&&el<g.dur){
    const free=g.cells.map((c,i)=>c?-1:i).filter(i=>i>=0);
    if(free.length){ const i=free[Math.floor(Math.random()*free.length)], type=Math.random()<.8?'ball':'foul'; g.cells[i]={type,exp:now+Math.max(700,1100-el*10)}; if(type==='ball') g.shots++; tapPaint(i,g.cells[i]); }
    g.next=now+Math.max(650,900-el*8);
  }
  whoTick(g);
}
function tapPick(btn){
  const g=MG.run; if(!g||g.game!=='tap'||g.ended) return; const i=Number(btn.dataset.to), c=g.cells[i]; if(!c) return; const pop=$('whoPop');
  g.cells[i]=null; tapPaint(i,null);
  if(c.type==='ball'){ g.streak++; g.makes++; const pts=5+Math.min(3,g.streak-1); g.score+=pts; if(pop) pop.textContent='+'+pts+(g.streak>=4?' 🔥':''); }
  else { g.streak=0; g.score=Math.max(0,g.score-8); if(pop) pop.textContent='−8 🟥'; }
  xHud(g);
}
/*MG-END*/

/*CARDS-START*/
/* Cromos coleccionables: sobre diari + extres pels minijocs (només diversió, sense punts del Fantasy) */
var CD={data:null,progress:null,checkedDay:null,request:0,filter:'all',page:0,go:null};
function cdEntity(k,id){ return k==='c'?(state.coaches||[]).find(x=>String(x.id)===String(id)):(state.players||[]).find(x=>String(x.id)===String(id)); }
function cdCoachPhoto(c){ return (c.photo_url&&String(c.photo_url).includes('/storage/v1/'))?c.photo_url:`entrenador-${c.id}.jpeg`; }
function cdInfo(k,id){
  const e=cdEntity(k,id); if(!e) return null;
  let team='Entrenador';
  if(k==='p') team=teamName(e.real_team_id)||''; else { const r=(state.coachTeams||[]).find(x=>String(x.coach_id)===String(id)); if(r) team='Entrenador · '+teamName(r.real_team_id); }
  return {name:whoName(e),team,photo:k==='c'?cdCoachPhoto(e):(e.photo_url||'logo.png')};
}
function cdHtml(k,id,rarity,opts){
  opts=opts||{}; const i=cdInfo(k,id), r=rarity||'normal'; if(!i) return '';
  const star=r==='gold'?'★ Or':r==='silver'?'★ Plata':'';
  return `<div class="cd r-${r}" data-ck="${k}" data-cdid="${id}"><div class="cd-ph"><img src="${escapeHtml(i.photo)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></div><div class="cd-n">${escapeHtml(i.name)}</div><div class="cd-t">${escapeHtml(i.team)}</div>${star?`<span class="cd-r">${star}</span>`:''}${opts.qty>1?`<span class="cd-q">×${opts.qty}</span>`:''}${opts.isNew?'<span class="cd-new">NOU</span>':''}</div>`;
}
const packGames=['fts','who','hl','mem','ord','eq','vf','tap'];
const madridDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
function gameDate(){
  const parts=Object.fromEntries(madridDate.formatToParts().map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function refreshPackDay(){ if(state.teamId&&CD.checkedDay!==gameDate()) loadCards(); }
setInterval(refreshPackDay,60000);
async function loadCards(){
  const card=$('cdCard'); if(!card) return;
  const owner=state.teamId, req=++CD.request;
  CD.checkedDay=gameDate();
  const [d,progress,sales]=await Promise.all([
    lgCall('get_my_cards').catch(()=>null),lgCall('get_my_pack_progress').catch(()=>null),lgCall('get_card_sales_today').catch(()=>null)
  ]);
  if(state.teamId!==owner||CD.request!==req) return;
  CD.data=d; CD.progress=progress; CD.sales=sales;
  card.style.display=d?'':'none';
  if(d) renderCardsCard(); else renderPackProgress();
}
function cdOwnedMap(){ const m={}; ((CD.data&&CD.data.cards)||[]).forEach(c=>{ m[c.kind+':'+c.id]=c; }); return m; }
function renderPackProgress(){
  const p=CD.progress, current=p?.date===gameDate()&&Array.isArray(p.games);
  const earned=new Set(current?p.games.filter(g=>packGames.includes(g)):[]);
  document.querySelectorAll('[data-pack-game]').forEach(el=>{
    const done=earned.has(el.dataset.packGame);
    el.textContent=current?(done?'✓ Sobre guanyat avui':'Sobre extra disponible'):'Estat del sobre no disponible';
    el.classList.toggle('earned',done);
  });
  const el=$('packProgress'); if(!el) return;
  const d=CD.data; if(!d){ el.replaceChildren(); return; }
  const daily=d.daily_ready===true?'Disponible':d.daily_ready===false?'Ja obert':'Estat no disponible';
  const extra=Math.max(0,Number(d.packs||0)-(d.daily_ready===true?1:0));
  el.innerHTML=`<div><strong>Sobre diari</strong><span>${daily}</span></div><div><strong>Minijocs avui</strong><span>${current?`${earned.size} de ${packGames.length} sobres guanyats`:'Progrés no disponible'}</span></div><div><strong>Sobres extres per obrir</strong><span>${extra}</span></div>`;
}
function renderCardsCard(){
  const d=CD.data; if(!d) return; const own=Object.keys(cdOwnedMap()).length, tot=(d.pool||[]).length||0, p=Number(d.packs||0);
  $('cdSub').textContent=`Tens ${own} de ${tot} cromos. El sobre diari i els extres són independents.`;
  const b=$('cdOpenBtn'); b.disabled=p<1; b.textContent=p>0?`🎁 Obrir sobre${p>1?` (${p})`:''}`:'🎁 Cap sobre ara';
  renderPackProgress();
}
function cdModal(id,inner){ let m=$(id); if(!m){ m=document.createElement('div'); m.id=id; m.className='mg-modal cd-modal'; document.body.appendChild(m); m.addEventListener('click',e=>{ if(e.target===m||e.target.closest('[data-cdx]')) cdCloseModal(m); }); }
  m.innerHTML=inner; m.style.display='flex'; document.body.style.overflow='hidden'; return m; }
function cdCloseModal(m){ m.style.display='none'; if(!document.querySelector('.cd-modal[style*="flex"]')) document.body.style.overflow=''; }
document.addEventListener('keydown',e=>{ if(e.key==='Escape') document.querySelectorAll('.cd-modal').forEach(m=>{ if(m.style.display==='flex') cdCloseModal(m); }); });

function cdBook(){
  const d=CD.data, own=cdOwnedMap(), items=(d.pool||[]).map(x=>({k:x.kind,id:x.id}));
  Object.values(own).forEach(c=>{ if(!items.find(x=>x.k===c.kind&&String(x.id)===String(c.id))) items.push({k:c.kind,id:c.id}); });
  const pages={}, order=[];
  const pg=tid=>{ const key=String(tid||0); if(!pages[key]){ pages[key]={id:key,name:tid?(teamName(tid)||'Equip'):'Altres',coaches:[],players:[]}; order.push(key); } return pages[key]; };
  items.forEach(x=>{ const info=cdInfo(x.k,x.id); if(!info) return; const e=cdEntity(x.k,x.id); const row={...x,own:own[x.k+':'+x.id],info};
    if(x.k==='p') pg(e.real_team_id).players.push(row);
    else { const ts=(state.coachTeams||[]).filter(r=>String(r.coach_id)===String(x.id)).map(r=>r.real_team_id); (ts.length?ts:[0]).forEach(t=>pg(t).coaches.push(row)); } });
  const list=order.map(k=>pages[k]).sort((a,b)=>a.id==='0'?1:b.id==='0'?-1:a.name.localeCompare(b.name));
  list.forEach(p=>{ p.players.sort((a,b)=>a.info.name.localeCompare(b.info.name)); p.coaches.sort((a,b)=>a.info.name.localeCompare(b.info.name)); const all=p.coaches.concat(p.players); p.have=all.filter(r=>r.own).length; p.total=all.length; });
  return {pages:list,have:Object.keys(own).length,total:items.length};
}
const CD_PRICE={normal:0.05,silver:0.10,gold:0.20}, CD_CAP=1.0;
function cdEur(v){ return Number(v).toFixed(2).replace('.',',')+' M€'; }
function cdDupes(){ let n=0,v=0; ((CD.data&&CD.data.cards)||[]).forEach(c=>{ const q=Number(c.qty||1)-1; if(q>0){ n+=q; v+=q*(CD_PRICE[c.rarity]||0.05); } }); return {n,v}; }
function cdCell(r){ const sell=r.own&&r.own.qty>1?`<button type="button" class="cd-sell" data-cdsell="${r.k}:${r.id}">💰 +${cdEur(CD_PRICE[r.own.rarity]||0.05).replace(' M€','')}</button>`:''; return r.own?`<div class="cd-cell">${cdHtml(r.k,r.id,r.own.rarity,{qty:r.own.qty})}${sell}</div>`:`<div class="cd miss"><div class="cd-ph">?</div><div class="cd-n">???</div><div class="cd-t">${escapeHtml(r.info.team)}</div></div>`; }
function cdOpenAlbum(dir){
  if(!CD.data) return; if(typeof dir!=='string') dir='';
  const b=cdBook(), n=b.pages.length, own=cdOwnedMap(); CD.page=Math.max(0,Math.min(CD.page||0,n)); const pi=CD.page;
  let sub='', body;
  if(pi===0){
    const pct=b.total?Math.round(b.have*100/b.total):0; sub='Portada i índex';
    body=`<div class="bk-cover"><img src="logo.png" alt="" onerror="this.style.display='none'"><div class="bk-script">Àlbum de cromos</div><div class="bk-sub">Fantasy Bàsquet Alella</div><div class="bk-stamp"><b>${b.have}</b><span>de ${b.total}</span></div><div class="cd-prog"><div style="width:${pct}%"></div></div><p class="bk-hs">${pct}% de la col·lecció</p></div><div class="cd-sec">Índex</div><div class="cd-idx">${b.pages.map((p,i)=>`<button type="button" data-cdgo="${i+1}"><span class="t">${escapeHtml(p.name)}</span><span class="dots"></span><small>${p.have}/${p.total}</small></button>`).join('')||'<p class="st-empty">Encara no hi ha cromos.</p>'}</div><p class="bk-hs" style="text-align:center">Toca un equip, o llisca el dit cap a l’esquerra per passar pàgina.</p>`;
  } else {
    const p=b.pages[pi-1]; sub=`Pàgina ${pi} de ${n}`;
    body=`<h3 class="bk-h">${escapeHtml(p.name)}</h3><div class="bk-hs">${p.have} de ${p.total} cromos d’aquest equip · toca un cromo per veure’n les estadístiques</div>`+(p.coaches.length?`<div class="cd-sec">Entrenadors</div><div class="cd-grid">${p.coaches.map(cdCell).join('')}</div>`:'')+(p.players.length?`<div class="cd-sec">Jugadors</div><div class="cd-grid">${p.players.map(cdCell).join('')}</div>`:'')+`<div class="bk-pn">— ${pi} —</div>`;
  }
  const dp=cdDupes(), soldT=Number(CD.sales&&CD.sales.sold_today||0), left=Math.max(0,CD_CAP-soldT);
  const sellBar=dp.n>0?`<div class="cd-sellbar"><span>🔁 ${dp.n} repetit${dp.n>1?'s':''} · es poden vendre avui fins a ${cdEur(Math.min(dp.v,left))}</span><button type="button" class="primary" data-cdsellall ${left<0.05?'disabled':''}>💰 Vendre repetits</button></div>`:`<div class="cd-sellbar off"><span>Els repetits es poden vendre per diners (preu: normal 0,05 · plata 0,10 · or 0,20 M€; màx. 1 M€ al dia).</span></div>`;
  const m=cdModal('cdAlbum',`<div class="mg-box cd-box cd-book"><div class="cd-bk-top"><div><b>Àlbum de cromos</b><small>${escapeHtml(sub)}</small></div><button type="button" class="cd-x" data-cdx aria-label="Tanca l’àlbum">✕</button></div>${sellBar}<div class="cd-page ${dir?'flip-'+dir:''}" id="cdPage">${body}</div><div class="cd-bar"><button type="button" data-cdnav="-1" aria-label="Pàgina anterior" ${pi===0?'disabled':''}>‹</button><button type="button" class="primary cd-close" data-cdx>✕ Tancar</button><button type="button" data-cdnav="1" aria-label="Pàgina següent" ${pi===n?'disabled':''}>›</button></div></div>`);
  const go=d=>{ const np=CD.page+d; if(np<0||np>n) return; CD.page=np; cdOpenAlbum(d>0?'next':'prev'); };
  m.onclick=e=>{ if(e.target===m||e.target.closest('[data-cdx]')) return cdCloseModal(m);
    const sl=e.target.closest('[data-cdsell]'); if(sl){ const [k,id]=sl.dataset.cdsell.split(':'); return cdSell(k,Number(id)); }
    if(e.target.closest('[data-cdsellall]')) return cdSell(null,null);
    const nv=e.target.closest('[data-cdnav]'); if(nv) return go(Number(nv.dataset.cdnav));
    const g=e.target.closest('[data-cdgo]'); if(g){ CD.page=Number(g.dataset.cdgo); return cdOpenAlbum('next'); }
    const c=e.target.closest('.cd:not(.miss)'); if(c){ const id=Number(c.dataset.cdid), pgx=pi>0?b.pages[pi-1]:null; if(c.dataset.ck==='c') openStats(id,'coach',pgx&&pgx.id!=='0'?pgx.id:null); else openStats(id); } };
  let sx=null; m.ontouchstart=e=>{ sx=e.touches[0].clientX; }; m.ontouchend=e=>{ if(sx===null) return; const dx=e.changedTouches[0].clientX-sx; sx=null; if(Math.abs(dx)>60) go(dx<0?1:-1); };
  CD.go=go;
}
document.addEventListener('keydown',e=>{ const m=$('cdAlbum'); if(m&&m.style.display==='flex'&&CD.go){ if(e.key==='ArrowRight') CD.go(1); else if(e.key==='ArrowLeft') CD.go(-1); } });
async function cdSell(k,id){
  if(!k){ const dp=cdDupes(), left=Math.max(0,CD_CAP-Number(CD.sales&&CD.sales.sold_today||0)); if(!confirm(`Vendre els teus repetits? Te’n quedes sempre una còpia de cada.\nGuanyaràs fins a ${cdEur(Math.min(dp.v,left))} (límit d’1 M€ al dia).`)) return; }
  try{
    const d=await lgCall('sell_cards',k?{p_kind:k,p_ref:id}:{});
    if(state.team) state.team.budget=Number(d.budget); try{ animateMoney($('budget'),Number(d.budget)); }catch{}
    await loadCards(); cdOpenAlbum(); if(typeof polishToast==='function') polishToast(`💰 Has venut ${d.sold} cromo${d.sold>1?'s':''} per ${cdEur(d.amount)}`);
  }catch(e){ alert('⚠️ '+(e.message||e)+(/function|schema/i.test(String(e.message))?' (l’administrador ha d’executar el pas 47).':'')); }
}
function cdBig(k,id,o){
  const m=cdModal('cdBig',`<div class="cd-bigwrap" data-cdx>${cdHtml(k,id,o.rarity,{qty:o.qty})}<p>${o.qty>1?`Tens ${o.qty} còpies d’aquest cromo.`:'Tens una còpia.'} Toca per tancar.</p></div>`);
  m.onclick=()=>cdCloseModal(m);
}
async function cdOpenPack(){
  const d=CD.data; if(!d||Number(d.packs)<1) return;
  const m=cdModal('cdPack',`<div class="mg-box cd-box cd-pk"><div class="mg-top"><b>🎁 Sobre de cromos</b><button data-cdx aria-label="Tanca">✕</button></div><div id="pkStage"><button class="pk-pack" id="pkGo" type="button"><span>🏀</span><b>CB Alella</b><small>Toca per obrir</small></button><button type="button" class="secondary" data-cdx style="margin:6px auto;display:block">Tancar</button></div></div>`);
  m.onclick=null;
  $('pkGo').onclick=async()=>{
    $('pkGo').disabled=true; let r;
    try{ r=await lgCall('open_pack'); }catch(e){ alert('⚠️ '+e.message); cdCloseModal(m); loadCards(); return; }
    loadCards();
    const cards=(r&&r.cards)||[]; let left=cards.length;
    $('pkStage').innerHTML=`<p class="st-empty" id="pkHint">Toca cada cromo per girar-lo</p><div class="pk-cards">${cards.map((c,i)=>`<div class="pk-flip" data-pi="${i}"><div class="pk-in"><div class="pk-back">🏀</div><div class="pk-front">${cdHtml(c.kind,c.id,c.rarity,{isNew:c.new})}</div></div></div>`).join('')}</div><div id="pkEnd"></div>`;
    $('pkStage').querySelectorAll('.pk-flip').forEach(el=>el.onclick=()=>{
      if(el.classList.contains('on')) return; el.classList.add('on'); const c=cards[Number(el.dataset.pi)]; if(c.rarity!=='normal'||c.new) confetti(); left--;
      if(left===0){ $('pkHint').textContent=`Tens ${r.packs_left||0} ${r.packs_left===1?'sobre':'sobres'} més.`; $('pkEnd').innerHTML=`<button class="primary" id="pkAlbum" type="button">📖 Veure l’àlbum</button> <button class="secondary" data-cdx type="button">Tancar</button>`; $('pkAlbum').onclick=()=>{ cdCloseModal(m); cdOpenAlbum(); }; } });
  };
}
function initCards(){
  const o=$('cdOpenBtn'), a=$('cdAlbumBtn'); if(o&&!o._cd){ o._cd=1; o.onclick=cdOpenPack; } if(a&&!a._cd){ a._cd=1; a.onclick=()=>{ if(CD.data) cdOpenAlbum(); }; }
  loadCards();
}
/*CARDS-END*/

/*POLISH-START*/
/* Capa d'estètica: marcador, menú inferior "Més", mode fosc, animacions i avisos */
function polishCount(el,to,fmt){
  if(!el) return; const from=el.dataset.pv===undefined?to:Number(el.dataset.pv); el.dataset.pv=to; const f=fmt||(v=>String(v));
  if(from===to||(typeof reduceMotion==='function'&&reduceMotion())){ el.textContent=f(to); return; }
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  const t0=performance.now(); (function step(t){ const k=Math.min(1,(t-t0)/800), e=1-Math.pow(1-k,3); el.textContent=f(from+(to-from)*e); if(k<1) requestAnimationFrame(step); })(t0);
}
function polishToast(msg){
  document.querySelectorAll('.pl-toast').forEach(x=>x.remove());
  const t=document.createElement('div'); t.className='pl-toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>{ t.style.transition='opacity .4s'; t.style.opacity='0'; setTimeout(()=>t.remove(),450); },3600);
}
function polishRankMove(pos){
  if(!pos||!state.teamId) return; const k='fq_lastpos_'+state.teamId; let last=0; try{ last=Number(localStorage.getItem(k)||0); }catch{}
  try{ localStorage.setItem(k,String(pos)); }catch{}
  if(last&&pos<last){ try{ confetti(); }catch{} polishToast(`🎉 Has pujat al ${pos}${pos===1?'r':pos===2?'n':pos===3?'r':'è'} lloc!`); }
}
(function polishInit(){
  const _ss=window.showSection;
  if(typeof _ss==='function'){ window.showSection=function(id){ const r=_ss.apply(this,arguments); try{ document.body.dataset.sec=id; polishSync(); }catch{} return r; }; showSection=window.showSection; }
  function polishSync(){ const t=document.querySelector('nav.tabs .tab.active'); if(t?.offsetWidth&&t.scrollIntoView&&!window.matchMedia('(max-width: 760px)').matches){ try{ t.scrollIntoView({inline:'center',block:'nearest',behavior:'smooth'}); }catch{} } }
  function build(){ document.body.dataset.sec=document.querySelector('.section.active')?.id||'home'; polishSync(); }
  function theme(){
    const b=document.getElementById('themeBtn'); if(!b) return; let d=false; try{ d=localStorage.getItem('fq_dark')==='1'; }catch{}
    const apply=v=>{ document.body.classList.toggle('dark',v); b.textContent=v?'☀️':'🌙'; b.title=v?'Mode clar':'Mode fosc'; };
    apply(d); b.addEventListener('click',()=>{ d=!d; apply(d); try{ localStorage.setItem('fq_dark',d?'1':'0'); }catch{} });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>{ build(); theme(); }); else { build(); theme(); }
})();
/*POLISH-END*/
/*AV-START*/
state.avatars=state.avatars||{};
async function loadAvatars(){
  try{ const r=await rpc('get_avatars',{}); if(r.ok){ const d=await r.json(); state.avatars=d&&typeof d==='object'?d:{}; } }catch{}
  return state.avatars;
}
function avUrl(a){
  if(!a) return '';
  if(a.k==='player'){ const p=(state.players||[]).find(x=>String(x.id)===String(a.r)); return p&&p.photo_url||''; }
  if(a.k==='coach'){ const c=(state.coaches||[]).find(x=>String(x.id)===String(a.r)); return c?cdCoachPhoto(c):''; }
  if(a.k==='upload') return `${SUPABASE_URL}/storage/v1/object/public/avatars/${a.r}/avatar.jpg?v=${a.v||0}`;
  return '';
}
function avHtml(teamId,name,cls){
  const a=(state.avatars||{})[String(teamId)], u=avUrl(a), nm=String(name||'?').trim();
  let h=0; for(const ch of nm) h=(h*31+ch.charCodeAt(0))%360;
  const ini=escapeHtml((nm.match(/[A-Za-zÀ-ÿ0-9]/)||['?'])[0].toUpperCase());
  return `<span class="av ${cls||''}" style="--h:${h}">${u?`<img src="${escapeHtml(u)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`:''}<i>${ini}</i></span>`;
}
function avClose(){ const m=$('avModal'); if(m) m.remove(); document.body.style.overflow=''; }
function avOpen(){
  if(!state.session){ return; }
  avClose();
  const myId=String(state.teamId), cur=(state.avatars||{})[myId];
  const m=document.createElement('div'); m.id='avModal'; m.className='av-modal';
  m.innerHTML=`<div class="av-box" role="dialog" aria-modal="true"><button class="av-x" data-av="close" aria-label="Tancar">✕</button>
  <h3>📷 La teva foto de perfil</h3>
  <div class="av-cur">${avHtml(myId,state.team?.team_name||state.team?.name||state.username,'av-xl')}<small>Només és una imatge per a la classificació: no vol dir que siguis aquesta persona.</small></div>
  <div id="avMsg" class="av-msg" role="status"></div>
  <div class="av-sec"><b>1. Fes-te una foto o tria-la de la galeria</b>
    <label class="primary av-file">📷 Escollir foto<input type="file" id="avFile" accept="image/*" hidden></label>
    <div id="avCrop" style="display:none"><canvas id="avCv" width="240" height="240"></canvas><input type="range" id="avZoom" min="1" max="3" step="0.01" value="1" aria-label="Zoom"><small>Arrossega per centrar la cara i fes zoom.</small><button class="primary" data-av="save">Desar aquesta foto</button></div></div>
  <div class="av-sec"><b>2. O tria una foto del club</b>
    <div class="av-tabs"><button class="secondary on" data-av="tab" data-k="player">Jugadors</button><button class="secondary" data-av="tab" data-k="coach">Entrenadors</button></div>
    <input id="avQ" placeholder="Cerca pel nom…" autocomplete="off"><div id="avGrid" class="av-grid"></div></div>
  ${cur?'<button class="secondary av-rm" data-av="none">🗑️ Treure la meva foto</button>':''}
  <p class="av-note">Si hi surt algú menor d’edat, cal el permís d’un adult. L’organització pot treure fotos inadequades.</p></div>`;
  document.body.appendChild(m); document.body.style.overflow='hidden';
  m._k='player'; avGrid();
  m.addEventListener('click',avClick);
  $('avQ').oninput=avGrid;
  $('avFile').onchange=e=>avPick(e.target.files&&e.target.files[0]);
}
function avGrid(){
  const m=$('avModal'); if(!m) return; const q=($('avQ').value||'').toLowerCase().trim(), k=m._k;
  const src=k==='player'?(state.players||[]).filter(p=>p.is_active!==false&&p.photo_url&&!/logo|placeholder/i.test(String(p.photo_url))):(state.coaches||[]).filter(c=>c.is_active!==false);
  const list=src.map(e=>({id:e.id,name:whoName(e),photo:k==='player'?e.photo_url:cdCoachPhoto(e)})).filter(x=>x.name&&(!q||x.name.toLowerCase().includes(q))).slice(0,60);
  $('avGrid').innerHTML=list.map(x=>`<button class="av-pick" data-av="club" data-k="${k}" data-id="${x.id}" title="${escapeHtml(x.name)}"><img src="${escapeHtml(x.photo)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'"><small>${escapeHtml(x.name)}</small></button>`).join('')||'<small>Cap resultat.</small>';
}
const AVS={img:null,z:1,ox:0,oy:0};
async function avPick(f){
  if(!f) return;
  try{ AVS.img=await createImageBitmap(f); }catch{ avMsg('No s’ha pogut llegir la foto. Prova’n una altra.',1); return; }
  AVS.z=1; AVS.ox=0; AVS.oy=0; $('avZoom').value=1; $('avCrop').style.display=''; avDraw();
  const cv=$('avCv'); let d=null;
  cv.onpointerdown=e=>{ d={x:e.clientX,y:e.clientY,ox:AVS.ox,oy:AVS.oy}; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove=e=>{ if(!d) return; const s=240/cv.getBoundingClientRect().width; AVS.ox=d.ox+(e.clientX-d.x)*s; AVS.oy=d.oy+(e.clientY-d.y)*s; avDraw(); };
  cv.onpointerup=cv.onpointercancel=()=>{ d=null; };
  $('avZoom').oninput=e=>{ AVS.z=Number(e.target.value); avDraw(); };
}
function avDraw(){
  const cv=$('avCv'), c=cv.getContext('2d'), im=AVS.img; if(!im) return;
  const base=240/Math.min(im.width,im.height), s=base*AVS.z, w=im.width*s, h=im.height*s;
  AVS.ox=Math.max(-(w-240)/2,Math.min((w-240)/2,AVS.ox)); AVS.oy=Math.max(-(h-240)/2,Math.min((h-240)/2,AVS.oy));
  c.fillStyle='#fff'; c.fillRect(0,0,240,240); c.drawImage(im,(240-w)/2+AVS.ox,(240-h)/2+AVS.oy,w,h);
}
function avMsg(t,bad){ const e=$('avMsg'); if(e){ e.textContent=t; e.className='av-msg'+(bad?' bad':''); } }
async function avSet(kind,ref){
  const r=await rpc('set_my_avatar',{p_kind:kind,p_ref:ref===undefined?null:ref}); const t=await r.text();
  if(!r.ok){ let mm=t; try{ mm=JSON.parse(t).message||t; }catch{} throw new Error(mm); }
}
async function avSave(){
  const btn=document.querySelector('[data-av="save"]'); if(btn) btn.disabled=true; avMsg('Pujant…');
  try{
    const out=document.createElement('canvas'); out.width=out.height=256; out.getContext('2d').drawImage($('avCv'),0,0,256,256);
    const blob=await new Promise(res=>out.toBlob(res,'image/jpeg',0.85));
    const uid=state.session?.user?.id; if(!uid) throw new Error('Cal iniciar sessió.');
    const r=await fetch(`${SUPABASE_URL}/storage/v1/object/avatars/${uid}/avatar.jpg`,{method:'POST',headers:{...headers(),'Content-Type':'image/jpeg','x-upsert':'true'},body:blob});
    if(!r.ok) throw new Error('No s’ha pogut pujar la foto ('+r.status+').');
    await avSet('upload'); await avDone('✅ Foto desada!');
  }catch(e){ avMsg('⚠️ '+(e.message||e),1); if(btn) btn.disabled=false; }
}
async function avDone(msg){
  await loadAvatars(); avClose(); if(typeof polishToast==='function') polishToast(msg); renderRanking(); avSyncBtn();
}
async function avClick(e){
  const t=e.target.closest('[data-av]'); if(!t) { if(e.target.id==='avModal') avClose(); return; }
  const a=t.dataset.av, m=$('avModal');
  try{
    if(a==='close') avClose();
    else if(a==='tab'){ m._k=t.dataset.k; m.querySelectorAll('[data-av="tab"]').forEach(b=>b.classList.toggle('on',b===t)); avGrid(); }
    else if(a==='save') avSave();
    else if(a==='club'){ avMsg('Desant…'); await avSet(t.dataset.k,Number(t.dataset.id)); await avDone('✅ Foto triada!'); }
    else if(a==='none'){ if(confirm('Vols treure la teva foto de perfil?')){ await avSet('none'); await avDone('Foto treta.'); } }
  }catch(err){ avMsg('⚠️ '+(err.message||err)+' (si és el primer cop, l’administrador ha d’executar el pas 46).',1); }
}
function avSyncBtn(){ const b=$('avBtn'); if(b) b.innerHTML=((state.avatars||{})[String(state.teamId)]?'📷 Canviar foto de perfil':'📷 Foto de perfil'); }
document.addEventListener('click',e=>{ if(e.target.closest('#avBtn,[data-avopen]')) avOpen(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape') avClose(); });
/*AV-END*/
/*FX-START*/
state.fx=state.fx||{enabled:false,cut:{}};
const FX_CDN='https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/';
async function loadFx(){
  try{ const r=await rpc('get_photo_fx',{}); if(r.ok){ const d=await r.json(); state.fx={enabled:!!(d&&d.enabled),cut:(d&&d.cut)||{}}; } }catch{}
  try{ fxAdminUi(); }catch{}
}
function fxPick(k,id,orig){
  const c=state.fx&&state.fx.enabled&&state.fx.cut[k+':'+id];
  if(c&&c.u&&orig&&(!c.s||c.s===orig)) return {src:c.u,cut:true};
  return {src:orig,cut:false};
}
function fxErr(img){
  if(img.dataset.orig&&!img.dataset.fxb){ img.dataset.fxb='1'; img.classList.remove('is-cut'); const v=img.closest('.player-visual'); if(v) v.classList.remove('has-cut'); img.src=img.dataset.orig; return; }
  fixImageError(img);
}
/* --- Administració --- */
const FXS={busy:false,stop:false,seg:null,resolve:null};
function fxItems(){
  const out=[];
  (state.players||[]).forEach(p=>{ if(p.photo_url) out.push({k:'p',kind:'player',id:p.id,src:p.photo_url,name:`${p.name||''} ${p.surname||''}`.trim()}); });
  (state.coaches||[]).forEach(c=>{ const ph=(c.photo_url&&c.photo_url.includes('/storage/v1/'))?c.photo_url:`entrenador-${c.id}.jpeg`; out.push({k:'c',kind:'coach',id:c.id,src:ph,name:String(coachName(c)||'')}); });
  return out;
}
function fxPending(){ return fxItems().filter(x=>{ const c=state.fx.cut[x.k+':'+x.id]; return !c||c.s!==x.src; }); }
function fxAdminUi(){ try{ const p=$('phPanel'); if(p&&p.open) phRender(); }catch{} try{ const p=$('tpPanel'); if(p&&p.open) tpRender(); }catch{}
  const st=$('fxState'); if(!st) return;
  const n=Object.keys(state.fx.cut).length, pend=fxPending().length;
  st.innerHTML=`Estat: <b>${state.fx.enabled?'🟢 Activat':'⚪ Desactivat'}</b> · retallades fetes: <b>${n}</b> · pendents: <b>${pend}</b>`;
  const t=$('fxToggle'); if(t) t.textContent=state.fx.enabled?'Desactivar fons':'Activar fons';
}
function fxMsg(t){ const e=$('fxProg'); if(e) e.textContent=t; }
function fxLoadLib(){
  return new Promise((ok,ko)=>{ if(window.SelfieSegmentation) return ok(); const s=document.createElement('script'); s.src=FX_CDN+'selfie_segmentation.js'; s.onload=ok; s.onerror=()=>ko(new Error('No s’ha pogut carregar el model de retallada (comprova internet o bloquejadors).')); document.head.appendChild(s); });
}
async function fxSegmenter(){
  await fxLoadLib();
  if(!FXS.seg){ const sg=new SelfieSegmentation({locateFile:f=>FX_CDN+f}); sg.setOptions({modelSelection:0}); sg.onResults(r=>{ if(FXS.resolve) FXS.resolve(r); }); await sg.initialize(); FXS.seg=sg; }
  return FXS.seg;
}
const IMGLY_URL='https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.5/+esm';
async function fxLoadImgly(){ if(FXS.imgly) return FXS.imgly; const m=await import(IMGLY_URL); FXS.imgly=m; return m; }
function fxCanvas(w,h){ const c=document.createElement('canvas'); c.width=w; c.height=h; return c; }
async function fxLoadBitmap(url,maxSide){
  const resp=await fetch(url,{mode:'cors'}); if(!resp.ok) throw new Error('No es pot llegir la foto ('+resp.status+')');
  const bmp=await createImageBitmap(await resp.blob());
  const k=Math.min(1,maxSide/Math.max(bmp.width,bmp.height)), w=Math.round(bmp.width*k), h=Math.round(bmp.height*k);
  const c=fxCanvas(w,h); c.getContext('2d',{willReadFrequently:true}).drawImage(bmp,0,0,w,h); if(bmp.close) bmp.close();
  return c;
}
/* Neteja la màscara: es queda amb la persona (peça més gran), esborra taques soltes i omple forats petits */
function fxClean(d,w,h){
  const n=w*h, lab=new Int32Array(n), sizes=[0]; let L=0; const st=new Int32Array(n);
  const flood=(start,test,id)=>{ let sp=0, c=0; st[sp++]=start; lab[start]=id;
    while(sp){ const i=st[--sp]; c++; const x=i%w, y=(i/w)|0;
      if(x>0&&!lab[i-1]&&test(i-1)){ lab[i-1]=id; st[sp++]=i-1; } if(x<w-1&&!lab[i+1]&&test(i+1)){ lab[i+1]=id; st[sp++]=i+1; }
      if(y>0&&!lab[i-w]&&test(i-w)){ lab[i-w]=id; st[sp++]=i-w; } if(y<h-1&&!lab[i+w]&&test(i+w)){ lab[i+w]=id; st[sp++]=i+w; } }
    return c; };
  const fg=i=>d[i*4+3]>127;
  let big=0;
  for(let i=0;i<n;i++) if(!lab[i]&&fg(i)){ L++; const c=flood(i,fg,L); sizes[L]=c; if(c>big) big=c; }
  const keep=new Uint8Array(L+1); for(let k=1;k<=L;k++) keep[k]=sizes[k]>=big*0.12?1:0;
  for(let i=0;i<n;i++) if(lab[i]>0&&!keep[lab[i]]) d[i*4+3]=0;
  // forats interiors petits -> opacs
  const lab2=new Int32Array(n); let B=0; const bsz=[0], touches=[0];
  const bg=i=>d[i*4+3]<=127;
  for(let i=0;i<n;i++){ if(lab2[i]||!bg(i)) continue; B++; let sp=0,c=0,tb=0; st[sp++]=i; lab2[i]=B;
    while(sp){ const j=st[--sp]; c++; const x=j%w, y=(j/w)|0; if(x===0||y===0||x===w-1||y===h-1) tb=1;
      if(x>0&&!lab2[j-1]&&bg(j-1)){ lab2[j-1]=B; st[sp++]=j-1; } if(x<w-1&&!lab2[j+1]&&bg(j+1)){ lab2[j+1]=B; st[sp++]=j+1; }
      if(y>0&&!lab2[j-w]&&bg(j-w)){ lab2[j-w]=B; st[sp++]=j-w; } if(y<h-1&&!lab2[j+w]&&bg(j+w)){ lab2[j+w]=B; st[sp++]=j+w; } }
    bsz[B]=c; touches[B]=tb; }
  for(let i=0;i<n;i++){ const k=lab2[i]; if(k&&!touches[k]&&bsz[k]<n*0.015) d[i*4+3]=255; }
}
function fxCountFg(d){ let f=0; for(let i=3;i<d.length;i+=4) if(d[i]>127) f++; return f; }
async function fxCutFast(url){
  const c=await fxLoadBitmap(url,720), w=c.width, h=c.height, x=c.getContext('2d',{willReadFrequently:true});
  const seg=await fxSegmenter();
  const res=await new Promise((ok,ko)=>{ FXS.resolve=ok; const to=setTimeout(()=>ko(new Error('El model no ha respost.')),20000); seg.send({image:c}).catch(ko).then(()=>clearTimeout(to)); });
  const m=fxCanvas(w,h), mx=m.getContext('2d',{willReadFrequently:true}); mx.drawImage(res.segmentationMask,0,0,w,h);
  const md=mx.getImageData(0,0,w,h).data, im=x.getImageData(0,0,w,h), d=im.data;
  let opaque=true; for(let i=3;i<md.length;i+=4){ if(md[i]!==255){ opaque=false; break; } }
  for(let i=0;i<d.length;i+=4){ const v=(opaque?md[i]:md[i+3])/255, t=Math.min(1,Math.max(0,(v-0.45)/0.25)); d[i+3]=Math.round(t*t*(3-2*t)*255); }
  fxClean(d,w,h);
  if(fxCountFg(d)<w*h*0.04) throw new Error('No s’ha detectat cap persona a la foto.');
  x.putImageData(im,0,0);
  return await new Promise(ok=>c.toBlob(ok,'image/png'));
}
async function fxCutPrecise(url){
  const c=await fxLoadBitmap(url,900);
  const inBlob=await new Promise(ok=>c.toBlob(ok,'image/png'));
  const m=await fxLoadImgly(); const rb=m.removeBackground||(m.default&&m.default.removeBackground)||m.default;
  const out=await rb(inBlob,{model:'isnet_fp16',output:{format:'image/png'}});
  const bmp=await createImageBitmap(out), r=fxCanvas(c.width,c.height), x=r.getContext('2d',{willReadFrequently:true}); x.drawImage(bmp,0,0,c.width,c.height); if(bmp.close) bmp.close();
  const im=x.getImageData(0,0,r.width,r.height);
  fxClean(im.data,r.width,r.height);
  if(fxCountFg(im.data)<r.width*r.height*0.04) throw new Error('No s’ha detectat cap persona a la foto.');
  x.putImageData(im,0,0);
  return await new Promise(ok=>r.toBlob(ok,'image/png'));
}
async function fxCut(url,engine){
  if(engine==='precise'&&!FXS.noPrecise){
    try{ return await fxCutPrecise(url); }
    catch(e){
      if(/detectat|llegir/.test(String(e.message))) throw e;
      if(!FXS.imgly){ FXS.noPrecise=true; FXS.fellBack=(e&&e.message)||'no s’ha pogut carregar'; }
      else FXS.fellBack='error en una foto';
    }
  }
  return await fxCutFast(url);
}
async function fxRun(limit,all){
  if(FXS.busy) return; if(!state.session) return alert('Cal iniciar sessió.');
  const list=(all?fxItems():fxPending()).slice(0,limit||1e9); if(!list.length){ fxMsg('No hi ha fotos pendents.'); return; }
  const engine=($('fxEngine')&&$('fxEngine').value)||'precise';
  FXS.busy=true; FXS.stop=false; FXS.noPrecise=false; FXS.fellBack=''; let ok=0, bad=0, wl=null; const t0=Date.now(); const prev=$('fxPrev'); if(prev) prev.innerHTML='';
  try{ if(navigator.wakeLock) wl=await navigator.wakeLock.request('screen'); }catch{}
  try{
    for(let i=0;i<list.length;i++){
      if(FXS.stop) break; const it=list[i];
      const eta=i>0?Math.round((Date.now()-t0)/i*(list.length-i)/1000):0;
      fxMsg(`Processant ${i+1}/${list.length}: ${it.name||it.id}…${eta?` (queden uns ${eta>90?Math.round(eta/60)+' min':eta+' s'})`:(engine==='precise'&&!FXS.imgly?' la primera vegada descarrega el model (uns 80 MB) i pot trigar':'')}`);
      try{
        const blob=await fxCut(it.src,engine);
        const path=`cutout/${it.kind}-${it.id}-${Date.now()}.png`;
        let up=null; for(let t=0;t<2;t++){ up=await fetch(`${SUPABASE_URL}/storage/v1/object/fotos/${path}`,{method:'POST',headers:{...headers(),'Content-Type':'image/png'},body:blob}); if(up.ok) break; await new Promise(r=>setTimeout(r,800)); }
        if(!up.ok) throw new Error('No s’ha pogut pujar ('+up.status+')');
        const url=`${SUPABASE_URL}/storage/v1/object/public/fotos/${path}`;
        const r=await rpc('admin_save_cutout',{p_kind:it.kind,p_ref:Number(it.id),p_url:url,p_src:it.src}); if(!r.ok) throw new Error((await r.text()).slice(0,120));
        state.fx.cut[it.k+':'+it.id]={u:url,s:it.src}; ok++;
        if(prev){ const th=await createImageBitmap(blob), tc=fxCanvas(56,70), tx=tc.getContext('2d'); const k=Math.max(56/th.width,70/th.height); tx.drawImage(th,(56-th.width*k)/2,0,th.width*k,th.height*k); if(th.close) th.close(); prev.insertAdjacentHTML('beforeend',`<span class="fx-th" title="${escapeHtml(it.name)}"><img src="${tc.toDataURL()}" alt=""></span>`); }
      }catch(e){ bad++; if(prev) prev.insertAdjacentHTML('beforeend',`<span class="fx-th bad" title="${escapeHtml((it.name||'')+': '+(e.message||e))}">⚠️</span>`); }
      fxAdminUi();
    }
    fxMsg(`Fet: ${ok} retallades${bad?`, ${bad} amb error (passa el ratolí per sobre del ⚠️; les fallades queden pendents i es poden reintentar)`:''}.${FXS.stop?' (aturat)':''}${FXS.fellBack?` ⚠️ El mode precís no ha funcionat (${FXS.fellBack}) i s’ha fet servir el ràpid.`:''} ${state.fx.enabled?'':'Encara està desactivat: prova-ho i activa’l quan t’agradi.'}`);
  }catch(e){ fxMsg('⚠️ '+(e.message||e)); }
  try{ if(wl) wl.release(); }catch{}
  FXS.busy=false; fxAdminUi();
}
async function fxToggle(){
  const on=!state.fx.enabled, r=await rpc('admin_set_photo_fx',{p_on:on});
  if(!r.ok){ const t=await r.text(); let m=t; try{ m=JSON.parse(t).message||t; }catch{} return alert('⚠️ '+m+' (has d’executar el pas 49).'); }
  state.fx.enabled=on; fxAdminUi(); try{ render(); if(typeof renderMarket==='function') renderMarket(); }catch{}
  fxMsg(on?'Fons activat per a tothom.':'Fons desactivat: tothom veu les fotos originals.');
}
async function fxClear(){
  if(!confirm('Esborrar totes les fotos retallades? Les fotos originals no es toquen.')) return;
  const r=await rpc('admin_clear_cutouts',{}); if(!r.ok) return alert('⚠️ '+(await r.text()).slice(0,140));
  state.fx.cut={}; fxAdminUi(); try{ render(); if(typeof renderMarket==='function') renderMarket(); }catch{}
  fxMsg('Retallades esborrades.'); const p=$('fxPrev'); if(p) p.innerHTML='';
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-fx]'); if(!b) return; const a=b.dataset.fx;
  if(a==='test') fxRun(3); else if(a==='all') fxRun(); else if(a==='redo'){ if(confirm('Tornar a retallar TOTES les fotos amb el mode triat? Substituirà les retallades actuals.')) fxRun(1e9,true); } else if(a==='stop'){ FXS.stop=true; fxMsg('Aturant…'); }
  else if(a==='toggle') fxToggle(); else if(a==='clear') fxClear();
});
/*FX-END*/
/*BU-START*/
const BU={rows:[],busy:false,people:null};
const BU_STOP=new Set(['de','del','la','el','les','i','y','da','di','van','von','jpg','jpeg','png','heic','webp','img','foto','photo','dsc','copia','copy','edit','editada']);
function buNorm(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); }
function buToks(s){ return buNorm(s).split(' ').filter(t=>t.length>=2&&!BU_STOP.has(t)); }
function buPeople(){
  if(BU.people) return BU.people;
  const out=[];
  (state.players||[]).filter(p=>p.is_active!==false).forEach(p=>out.push({key:'players:'+p.id,kind:'players',id:p.id,label:`${whoName(p)} · ${teamName(p.real_team_id)||'?'}`,name:buToks(p.name),sur:buToks(p.surname),team:buToks(teamName(p.real_team_id)||'').filter(t=>t.length>=3)}));
  (state.coaches||[]).filter(c=>c.is_active!==false).forEach(c=>out.push({key:'coaches:'+c.id,kind:'coaches',id:c.id,label:`🧑‍🏫 ${whoName(c)}`,name:buToks(c.name),sur:buToks(c.surname),team:[]}));
  return BU.people=out;
}
function buMatch(fileName,folder){
  const ft=buToks(fileName.replace(/\.[^.]+$/,'')), fset=new Set(ft), dset=new Set(buToks(folder));
  const scored=buPeople().map(x=>{
    const all=[...x.name,...x.sur]; if(!all.length) return {x,sc:0};
    const hits=all.filter(t=>fset.has(t)).length, sh=x.sur.length?x.sur.filter(t=>fset.has(t)).length:hits;
    if(!hits||!sh) return {x,sc:0};
    let sc=hits/all.length; if(sc<0.6) return {x,sc:0};
    const extra=ft.filter(t=>!all.includes(t)&&!x.team.includes(t)&&!/^\d+$/.test(t)&&t.length>=3).length; sc-=Math.min(.2,extra*0.03);
    if(x.team.some(t=>dset.has(t)||fset.has(t))) sc+=0.15;
    return {x,sc};
  }).filter(r=>r.sc>0).sort((a,b)=>b.sc-a.sc);
  if(!scored.length) return {m:null,note:'No he trobat cap coincidència'};
  if(scored[1]&&scored[1].sc>=scored[0].sc-0.05) return {m:null,note:'Dubtós: '+scored.slice(0,2).map(r=>r.x.label).join(' / ')};
  return {m:scored[0].x.key,note:''};
}
function buOptions(sel){
  const ppl=buPeople(), g=k=>ppl.filter(x=>x.kind===k).sort((a,b)=>a.label.localeCompare(b.label,'ca')).map(x=>`<option value="${x.key}"${x.key===sel?' selected':''}>${escapeHtml(x.label)}</option>`).join('');
  return `<option value="">— no pujar —</option><optgroup label="Jugadors">${g('players')}</optgroup><optgroup label="Entrenadors">${g('coaches')}</optgroup>`;
}
function buRender(){
  const box=$('buList'); if(!box) return;
  const ppl=buPeople(), n=BU.rows.filter(r=>r.sel).length, dups=new Set(), seen=new Set();
  BU.rows.forEach(r=>{ if(r.sel){ if(seen.has(r.sel)) dups.add(r.sel); seen.add(r.sel); } });
  box.innerHTML=BU.rows.map((r,i)=>{
    const lab=r.sel?(ppl.find(x=>x.key===r.sel)||{}).label:'';
    return `<div class="bu-row${r.status==='ok'?' ok':r.status==='err'?' bad':''}" data-i="${i}"><img class="bu-th" src="${r.thumb||''}" alt=""><div class="bu-mid"><small title="${escapeHtml(r.path)}">${escapeHtml(r.file.name)}</small><select data-bu-sel="${i}" ${BU.busy?'disabled':''}>${r.sel?`<option value="${r.sel}" selected>${escapeHtml(lab)}</option><option value="">— no pujar —</option>`:`<option value="" selected>— no pujar —</option>`}</select><em>${r.status==='ok'?'✅ pujada':r.status==='err'?'⚠️ '+escapeHtml(r.err||''):r.status==='up'?'⏳ pujant…':(r.sel&&dups.has(r.sel)?'⚠️ aquest nom surt repetit: només es pujarà la primera':escapeHtml(r.note||''))}</em></div></div>`; }).join('');
  const ok=BU.rows.filter(r=>r.status==='ok').length;
  $('buSum').textContent=BU.rows.length?`${BU.rows.length} fotos · ${n} assignades · ${BU.rows.length-n} sense assignar${ok?` · ${ok} pujades`:''}`:'';
  const up=$('buGo'); if(up) up.disabled=BU.busy||!n;
}
async function buThumb(file){
  try{ const bm=await createImageBitmap(file), k=Math.min(1,96/Math.max(bm.width,bm.height)), c=document.createElement('canvas'); c.width=Math.max(1,Math.round(bm.width*k)); c.height=Math.max(1,Math.round(bm.height*k)); c.getContext('2d').drawImage(bm,0,0,c.width,c.height); if(bm.close) bm.close(); return c.toDataURL('image/jpeg',.6); }catch{ return ''; }
}
async function buAdd(files){
  BU.people=null; const list=[...files].filter(f=>/^image\//.test(f.type)||/\.(jpe?g|png|webp|heic)$/i.test(f.name));
  if(!list.length){ $('buMsg').textContent='No hi ha cap imatge.'; return; }
  const start=BU.rows.length;
  list.forEach(f=>{ const path=f.webkitRelativePath||f.name, folder=path.includes('/')?path.slice(0,path.lastIndexOf('/')):''; const m=buMatch(f.name,folder); BU.rows.push({file:f,path,sel:m.m,note:m.note,status:'',thumb:''}); });
  $('buMsg').textContent=''; buRender();
  for(let i=start;i<BU.rows.length;i++){ BU.rows[i].thumb=await buThumb(BU.rows[i].file); const im=document.querySelector(`.bu-row[data-i="${i}"] .bu-th`); if(im) im.src=BU.rows[i].thumb; }
}
async function buGo(){
  if(BU.busy||!state.session) return;
  const seen=new Set(), todo=BU.rows.filter(r=>{ if(!r.sel||r.status==='ok') return false; if(seen.has(r.sel)) return false; seen.add(r.sel); return true; });
  if(!todo.length) return;
  if(!confirm(`Pujar ${todo.length} fotos? Substituiran les fotos actuals d’aquestes persones.`)) return;
  BU.busy=true; let ok=0, bad=0, done=0; buRender();
  const work=async r=>{
    const [kind,id]=r.sel.split(':'); r.status='up'; buRender();
    try{
      const blob=await compressImage(r.file,900), path=`${kind}/${id}-${Date.now()}.jpg`;
      const up=await fetch(`${SUPABASE_URL}/storage/v1/object/fotos/${path}`,{method:'POST',headers:{...headers(),'Content-Type':'image/jpeg'},body:blob});
      if(!up.ok) throw new Error('pujada '+up.status);
      const url=`${SUPABASE_URL}/storage/v1/object/public/fotos/${path}`;
      const q=await rpc('admin_set_photo',{p_kind:kind,p_id:Number(id),p_url:url}); if(!q.ok){ const t=await q.text(); let m=t; try{ m=JSON.parse(t).message||t; }catch{} throw new Error(m.slice(0,100)); }
      r.status='ok'; ok++;
    }catch(e){ r.status='err'; r.err=e.message||String(e); bad++; }
    done++; $('buMsg').textContent=`Pujant… ${done}/${todo.length}`; buRender();
  };
  const q=[...todo]; await Promise.all([0,1].map(async()=>{ while(q.length){ await work(q.shift()); } }));
  BU.busy=false; $('buMsg').textContent=`Fet: ${ok} fotos pujades${bad?`, ${bad} amb error (les pots reintentar amb “Pujar”)`:''}.`;
  buRender(); try{ await loadData(); await loadAdminData(); }catch{} try{ fxAdminUi(); }catch{}
}
document.addEventListener('change',e=>{
  const f=e.target.closest('#buFiles,#buFolder'); if(f){ buAdd(f.files); f.value=''; return; }
  const s=e.target.closest('[data-bu-sel]'); if(s){ const r=BU.rows[Number(s.dataset.buSel)]; if(r){ r.sel=s.value||null; r.note=''; r.status=''; buRender(); } }
});
document.addEventListener('focusin',e=>{ const s=e.target.closest&&e.target.closest('[data-bu-sel]'); if(s&&!s.dataset.full){ const r=BU.rows[Number(s.dataset.buSel)]; s.innerHTML=buOptions(r&&r.sel); s.dataset.full='1'; } });
document.addEventListener('click',e=>{ const b=e.target.closest('[data-bu]'); if(!b) return; if(b.dataset.bu==='go') buGo(); else if(b.dataset.bu==='clear'&&!BU.busy){ BU.rows=[]; $('buMsg').textContent=''; buRender(); } });
/*BU-END*/
/*PH-START*/
const PH={q:'',team:'',kind:'players',miss:false,download:null};
const PH_EXT={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif','image/gif':'gif','image/heic':'heic','image/heif':'heif'};
function clearPhotoPanel(){
  PH.download?.abort(); PH.download=null;
  PH.q=''; PH.team=''; PH.miss=false;
  $('phQ').value=''; $('phTeam').value=''; $('phMiss').checked=false;
  $('phPanel').open=false; $('phGrid').replaceChildren(); $('phDownloadStatus').textContent='';
}
function phDownloadUrl(src){
  if(!src) return null;
  try{
    const base=new URL('./',location.href), url=new URL(src,base);
    if(url.username||url.password) return null;
    if(url.origin===base.origin&&url.pathname.startsWith(base.pathname)) return url;
    if(url.origin===new URL(SUPABASE_URL).origin&&url.pathname.startsWith('/storage/v1/object/public/fotos/')) return url;
  }catch{}
  return null;
}
async function phDownload(button){
  if(!state.admin||!state.session||PH.download) return;
  const player=phItems().pl.find(x=>String(x.id)===button.dataset.phDownload);
  const url=phDownloadUrl(player?.src);
  if(!url) return;
  const status=$('phDownloadStatus'), pending=new AbortController();
  PH.download=pending; button.disabled=true;
  status.textContent=`Preparant la foto de ${player.name}…`;
  try{
    const r=await fetch(url,{signal:pending.signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
    if(!r.ok) throw new Error('Foto no disponible');
    const blob=await r.blob(), ext=PH_EXT[blob.type];
    if(!ext||!blob.size) throw new Error('Format no disponible');
    if(!state.admin||!state.session||pending.signal.aborted) return;
    const label=buNorm(player.name).replace(/ /g,'-').slice(0,120)||'jugador';
    const link=document.createElement('a'), objectUrl=URL.createObjectURL(blob);
    link.href=objectUrl; link.download=`${label}.${ext}`; link.hidden=true;
    document.body.append(link); link.click();
    setTimeout(()=>{link.remove(); URL.revokeObjectURL(objectUrl);},60000);
    status.textContent=`Descàrrega iniciada: ${label}.${ext}`;
  }catch{
    if(!pending.signal.aborted) status.textContent=`No s’ha pogut descarregar la foto de ${player.name}. Torna-ho a provar.`;
  }finally{
    if(PH.download===pending) PH.download=null;
    button.disabled=false;
  }
}
function phItems(){
  const pl=(state.players||[]).filter(p=>p.is_active!==false).map(p=>({kind:'players',id:p.id,name:whoName(p),team:teamName(p.real_team_id)||'',tid:String(p.real_team_id||''),src:(p.photo_url&&!/logo|placeholder/i.test(String(p.photo_url)))?p.photo_url:''}));
  const co=(state.coaches||[]).filter(c=>c.is_active!==false).map(c=>({kind:'coaches',id:c.id,name:String(coachName(c)||whoName(c)||''),team:'Entrenador',tid:'',src:(c.photo_url&&String(c.photo_url).includes('/storage/v1/'))?c.photo_url:''}));
  return {pl,co};
}
function phRender(){
  const box=$('phGrid'); if(!box||!state.admin||!state.session) return;
  const {pl,co}=phItems();
  const all=PH.kind==='players'?pl:co;
  const sel=$('phTeam');
  if(sel){ sel.style.display=PH.kind==='players'?'':'none'; if(!sel.dataset.ok||sel.dataset.n!==String((state.realTeams||state.teams||[]).length)){ const ts=[...new Map(pl.map(x=>[x.tid,x.team])).entries()].filter(x=>x[0]).sort((a,b)=>a[1].localeCompare(b[1],'ca')); sel.innerHTML='<option value="">Tots els equips</option>'+ts.map(([id,n])=>`<option value="${id}">${escapeHtml(n)}</option>`).join(''); sel.value=PH.team; sel.dataset.ok='1'; sel.dataset.n=String((state.realTeams||state.teams||[]).length); } }
  const q=buNorm(PH.q).split(' ').filter(Boolean);
  const list=all.filter(x=>q.every(term=>buNorm(x.name).includes(term))&&(PH.kind!=='players'||!PH.team||x.tid===PH.team)&&(!PH.miss||!x.src)).sort((a,b)=>a.name.localeCompare(b.name,'ca'));
  const withPh=all.filter(x=>x.src).length;
  $('phSum').textContent=`${withPh} de ${all.length} amb foto · ${all.length-withPh} sense foto · es mostren ${list.length}`;
  box.innerHTML=list.length?list.map(x=>{
    const photo=x.src?`<img src="${escapeHtml(x.src)}" alt="" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('i'),{textContent:'⚠️'}))">`:'<i>📷</i>';
    const id=escapeHtml(x.id), name=escapeHtml(x.name), team=escapeHtml(x.team);
    const download=x.kind==='players'&&phDownloadUrl(x.src)?`<button type="button" class="secondary ph-download" data-ph-download="${id}" aria-label="Descarrega la foto de ${name}, ${team}">Descarrega la foto</button>`:'';
    return `<div class="ph-entry"><button type="button" class="ph-t${x.src?'':' ph-miss'}" data-ph-kind="${x.kind}" data-ph-id="${id}" title="Reenquadrar / veure">${photo}<span>${name}</span><small>${team}</small></button>${download}</div>`;
  }).join(''):'<p class="st-empty">Cap resultat.</p>';
}
document.addEventListener('input',e=>{ if(e.target.id==='phQ'){ PH.q=e.target.value; phRender(); } });
document.addEventListener('change',e=>{
  if(e.target.id==='phTeam'){ PH.team=e.target.value; phRender(); }
  else if(e.target.id==='phMiss'){ PH.miss=e.target.checked; phRender(); }
});
document.addEventListener('click',e=>{
  const d=e.target.closest('[data-ph-download]'); if(d){ phDownload(d); return; }
  const k=e.target.closest('[data-ph-k]'); if(k){ PH.kind=k.dataset.phK; document.querySelectorAll('[data-ph-k]').forEach(b=>b.classList.toggle('primary',b===k)); document.querySelectorAll('[data-ph-k]').forEach(b=>b.classList.toggle('secondary',b!==k)); phRender(); return; }
  const t=e.target.closest('[data-ph-id]'); if(t){ const src=t.querySelector('img'); if(!src) return alert('Aquesta persona encara no té foto. Pots pujar-la amb “Pujar fotos en bloc” o amb el botó 📷 de la gestió de jugadors.'); openCrop(t.dataset.phKind,Number(t.dataset.phId)); }
});
document.addEventListener('toggle',e=>{ if(e.target.id==='phPanel'&&e.target.open) phRender(); },true);
/*PH-END*/
/*TP-START*/
function tpRender(){
  const box=$('tpList'); if(!box) return;
  box.innerHTML=(state.teams||[]).map(t=>`<div class="tp-row" data-tp="${t.id}"><div class="tp-th">${t.photo_url?`<img src="${escapeHtml(t.photo_url)}" alt="" loading="lazy">`:'<i>📷</i>'}</div><div class="tp-mid"><b>${escapeHtml(t.name)}</b><small class="tp-msg"></small><div class="card-actions"><label class="primary bu-file">${t.photo_url?'Canviar':'Pujar'} foto<input type="file" accept="image/*" data-tp-file="${t.id}" hidden></label>${t.photo_url?`<button type="button" class="secondary" data-tp-del="${t.id}">Treure</button>`:''}</div></div></div>`).join('');
}
async function tpSave(id,url){
  const q=await rpc('admin_set_team_photo',{p_team_id:Number(id),p_url:url});
  if(!q.ok){ const t=await q.text(); let m=t; try{ m=JSON.parse(t).message||t; }catch{} throw new Error(m.slice(0,120)); }
}
async function tpUpload(id,file){
  const row=document.querySelector(`.tp-row[data-tp="${id}"] .tp-msg`); const say=m=>{ if(row) row.textContent=m; };
  try{
    say('Pujant…');
    const blob=await compressImage(file,1600), path=`teams/${id}-${Date.now()}.jpg`;
    const up=await fetch(`${SUPABASE_URL}/storage/v1/object/fotos/${path}`,{method:'POST',headers:{...headers(),'Content-Type':'image/jpeg'},body:blob});
    if(!up.ok) throw new Error('pujada '+up.status);
    await tpSave(id,`${SUPABASE_URL}/storage/v1/object/public/fotos/${path}`);
    await loadData(); tpRender();
  }catch(e){ say('Error: '+(e.message||e)+(/schema|column|function/i.test(e.message||'')?' (has executat el pas 54 al SQL Editor?)':'')); }
}
document.addEventListener('change',e=>{ const f=e.target.closest('[data-tp-file]'); if(f&&f.files[0]){ const file=f.files[0]; tpUpload(f.dataset.tpFile,file); f.value=''; } });
document.addEventListener('click',async e=>{ const d=e.target.closest('[data-tp-del]'); if(!d) return; if(!confirm('Treure la foto d’aquest equip?')) return; try{ await tpSave(d.dataset.tpDel,''); await loadData(); tpRender(); }catch(err){ alert('Error: '+(err.message||err)); } });
document.addEventListener('toggle',e=>{ if(e.target.id==='tpPanel'&&e.target.open) tpRender(); },true);
/*TP-END*/




/*NEWS-START*/
const NEWS_ID='news-avatars-v100';
function newsSeen(){ try{ return localStorage.getItem(NEWS_ID)==='1'; }catch{ return false; } }
function newsMark(){ try{ localStorage.setItem(NEWS_ID,'1'); }catch{} }
function newsClose(){ const m=$('newsModal'); if(m) m.remove(); newsMark(); }
function newsShow(){
  if($('newsModal')||$('avModal')) return;
  const m=document.createElement('div'); m.id='newsModal'; m.className='av-modal';
  m.innerHTML=`<div class="av-box news-box" role="dialog" aria-modal="true"><button class="av-x" data-news="close" aria-label="Tancar">✕</button>
  <div class="news-tag">🆕 NOVETAT</div><h3>Ja pots tenir la teva foto de perfil!</h3>
  <div class="news-av">${avHtml(state.teamId,state.team?.team_name||state.team?.name||state.username,'av-xl')}</div>
  <p>Fes-te una foto, tria-la de la galeria o escull la d’un jugador o entrenador del club. Apareixerà al <b>podi</b> i a la <b>classificació</b>.</p>
  <button class="primary" data-news="go" style="width:100%">📷 Posar la meva foto</button>
  <button class="secondary" data-news="close" style="width:100%;margin-top:8px">Més tard</button></div>`;
  m.addEventListener('click',e=>{ const t=e.target.closest('[data-news]'); if(!t){ if(e.target===m) newsClose(); return; } const a=t.dataset.news; newsClose(); if(a==='go') avOpen(); });
  document.body.appendChild(m);
}
(function(){
  if(newsSeen()) return; let n=0;
  const iv=setInterval(async()=>{
    if(++n>90||newsSeen()){ clearInterval(iv); return; }
    if(!state.session||!state.teamId||!(state.players||[]).length) return;
    clearInterval(iv);
    await loadAvatars();
    if((state.avatars||{})[String(state.teamId)]){ newsMark(); return; }
    newsShow();
  },1000);
})();
/*NEWS-END*/


